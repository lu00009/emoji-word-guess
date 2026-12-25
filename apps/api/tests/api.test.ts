import { randomUUID } from "node:crypto";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { EnvConfig } from "../src/config.js";
import { InMemoryCacheClient } from "../src/services/cache.js";
import {
  calculateCorrectScore,
  getRemainingSeconds
} from "../src/services/scoring.js";
import {
  ACCESS_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  OIDC_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  generateOpaqueToken,
  hashToken,
  signAccessToken
} from "../src/services/tokens.js";
import { FakeAppStore } from "./fakeStore.js";

const APP_ORIGIN = "http://localhost:5173";
const TEST_SECRET = "test-secret-key-with-at-least-32-chars!";

function makeConfig(overrides: Partial<EnvConfig> = {}): EnvConfig {
  return {
    nodeEnv: "test",
    isProd: false,
    appOrigin: APP_ORIGIN,
    apiPort: 3001,
    databaseUrl: "",
    upstashRedisRestUrl: "",
    upstashRedisRestToken: "",
    googleClientId: "test-client-id",
    googleClientSecret: "test-client-secret",
    accessTokenSecret: TEST_SECRET,
    cookieSecure: false,
    adminEmails: new Set(["admin@example.com"]),
    tmdbReadToken: "",
    tmdbApiKey: "",
    ...overrides
  };
}

function extractCookie(setCookies: string[] | string | undefined, name: string): string | null {
  const list = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
  const prefix = `${name}=`;
  for (const header of list) {
    const first = header.split(";")[0]?.trim();
    if (first?.startsWith(prefix)) {
      return decodeURIComponent(first.slice(prefix.length));
    }
  }
  return null;
}

async function seedAuthCookies(
  store: FakeAppStore,
  role: "user" | "admin" = "user"
): Promise<{
  userId: string;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  cookieHeader: string[];
}> {
  const email = role === "admin" ? "admin@example.com" : "player@example.com";
  const user = await store.upsertUserFromGoogle({
    googleSub: `google-${role}-${randomUUID()}`,
    email,
    name: role === "admin" ? "Admin User" : "Player One",
    pictureUrl: null,
    role
  });

  const accessToken = await signAccessToken(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      pictureUrl: null,
      role: user.role
    },
    TEST_SECRET
  );

  const refreshToken = generateOpaqueToken(32);
  await store.createRefreshToken({
    userId: user.id,
    familyId: randomUUID(),
    tokenHash: hashToken(refreshToken),
    expiresAt: new Date(Date.now() + 60_000)
  });

  const csrfToken = generateOpaqueToken(24);
  return {
    userId: user.id,
    accessToken,
    refreshToken,
    csrfToken,
    cookieHeader: [
      `${ACCESS_COOKIE_NAME}=${accessToken}`,
      `${REFRESH_COOKIE_NAME}=${refreshToken}`,
      `${CSRF_COOKIE_NAME}=${csrfToken}`
    ]
  };
}

describe("Scoring", () => {
  it("awards 100 base points plus 3 per second left", () => {
    expect(calculateCorrectScore(30)).toBe(190);
    expect(calculateCorrectScore(10)).toBe(130);
    expect(calculateCorrectScore(0)).toBe(100);
    expect(calculateCorrectScore(-5)).toBe(100);
    expect(calculateCorrectScore(45)).toBe(190);
  });

  it("computes remaining seconds clamped to 0..30", () => {
    const now = new Date("2026-01-01T00:00:10.000Z");
    expect(getRemainingSeconds(new Date("2026-01-01T00:00:40.000Z"), now)).toBe(30);
    expect(getRemainingSeconds(new Date("2026-01-01T00:00:22.200Z"), now)).toBe(13);
    expect(getRemainingSeconds(new Date("2026-01-01T00:00:09.000Z"), now)).toBe(0);
  });
});

describe("Security headers & CORS", () => {
  it("sets CSP and security headers on API responses", async () => {
    const app = createApp({
      config: makeConfig(),
      store: new FakeAppStore(),
      cache: new InMemoryCacheClient()
    });

    const res = await request(app)
      .get("/api/health")
      .set("Origin", APP_ORIGIN);

    expect(res.status).toBe(200);
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["access-control-allow-origin"]).toBe(APP_ORIGIN);
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("does not allow arbitrary CORS origins", async () => {
    const app = createApp({
      config: makeConfig(),
      store: new FakeAppStore(),
      cache: new InMemoryCacheClient()
    });

    const res = await request(app)
      .get("/api/health")
      .set("Origin", "https://evil.example");

    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("CSRF protection", () => {
  it("rejects state-changing requests with missing/wrong Origin or CSRF token", async () => {
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });

    const auth = await seedAuthCookies(store, "user");

    // Missing Origin
    const noOrigin = await request(app)
      .post("/api/games")
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    expect(noOrigin.status).toBe(403);

    // Wrong Origin
    const badOrigin = await request(app)
      .post("/api/games")
      .set("Origin", "https://evil.example")
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    expect(badOrigin.status).toBe(403);

    // Missing CSRF token
    const noCsrf = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader);
    expect(noCsrf.status).toBe(403);

    // Mismatched CSRF token
    const badCsrf = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", "wrong-token-value-123456");
    expect(badCsrf.status).toBe(403);

    // Valid Origin + CSRF token succeeds
    const ok = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    expect(ok.status).toBe(201);
  });
});

describe("Game integrity & no answer leak", () => {
  it("never leaks unsolved answers and prevents double-submit after solving", async () => {
    let currentTime = new Date("2026-01-01T12:00:00.000Z");
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      now: () => currentTime
    });

    const auth = await seedAuthCookies(store, "user");

    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(startRes.status).toBe(201);
    const gameId = startRes.body.game.id as string;

    // Verify no answer leaked anywhere in the payload
    expect(startRes.body.currentQuestion.answer).toBeUndefined();
    for (const q of startRes.body.questions) {
      expect(q.answer).toBeUndefined();
    }

    const stored = await store.getGameWithQuestions(gameId);
    const firstQuestion = stored!.questions[0]!;
    expect(JSON.stringify(startRes.body)).not.toContain(firstQuestion.title);

    // Advance 10 seconds -> 20s left -> score should be 100 + 3*20 = 160
    currentTime = new Date("2026-01-01T12:00:10.000Z");

    const wrongGuess = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: 999999 });

    expect(wrongGuess.status).toBe(200);
    expect(wrongGuess.body.correct).toBe(false);
    expect(wrongGuess.body.attemptsRemaining).toBe(2);
    expect(wrongGuess.body.answer).toBeUndefined();

    const rightGuess = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: firstQuestion.tmdbId });

    expect(rightGuess.status).toBe(200);
    expect(rightGuess.body.correct).toBe(true);
    expect(rightGuess.body.scoreAwarded).toBe(160);
    expect(rightGuess.body.answer.tmdbId).toBe(firstQuestion.tmdbId);

    // Double-submit rejected with 409
    const duplicate = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: firstQuestion.tmdbId });

    expect(duplicate.status).toBe(409);
  });

  it("does not time out at 31s under the 180s game timer, and times out remaining puzzles at 181s", async () => {
    let currentTime = new Date("2026-01-01T12:00:00.000Z");
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      now: () => currentTime
    });

    const auth = await seedAuthCookies(store, "user");
    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    const gameId = startRes.body.game.id as string;
    const stored = await store.getGameWithQuestions(gameId);
    const firstQuestion = stored!.questions[0]!;

    // At +31s, the 180s shared game timer still has 149s left
    currentTime = new Date("2026-01-01T12:00:31.000Z");
    const midState = await request(app)
      .get(`/api/games/${gameId}`)
      .set("Cookie", auth.cookieHeader);
    expect(midState.status).toBe(200);
    expect(midState.body.game.status).toBe("in_progress");
    expect(midState.body.game.remainingSeconds).toBe(149);

    // Jump past 180s total active play
    currentTime = new Date("2026-01-01T12:03:01.000Z");

    const lateGuess = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: firstQuestion.tmdbId });

    expect(lateGuess.status).toBe(200);
    expect(lateGuess.body.correct).toBe(false);
    expect(lateGuess.body.questionStatus).toBe("timeout");
    expect(lateGuess.body.scoreAwarded).toBe(0);
    expect(lateGuess.body.gameCompleted).toBe(true);
    expect(lateGuess.body.gameRemainingSeconds).toBe(0);
    expect(lateGuess.body.answer.tmdbId).toBe(firstQuestion.tmdbId);
    expect(lateGuess.body.answer.posterPath).toBeTruthy();

    // All unresolved questions should also have poster paths populated for Results
    const afterTimeout = await request(app)
      .get(`/api/games/${gameId}`)
      .set("Cookie", auth.cookieHeader);
    expect(afterTimeout.status).toBe(200);
    for (const q of afterTimeout.body.questions) {
      expect(q.status).toBe("timeout");
      expect(q.answer.posterPath).toBeTruthy();
    }
  });
});

describe("Refresh token rotation & reuse detection", () => {
  it("rotates refresh tokens and revokes the whole family on reuse", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });

    const auth = await seedAuthCookies(store, "user");

    // 1st refresh rotates token1 -> token2
    const firstRefresh = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(firstRefresh.status).toBe(200);
    const rotatedToken = extractCookie(
      firstRefresh.headers["set-cookie"],
      REFRESH_COOKIE_NAME
    );
    expect(rotatedToken).toBeTruthy();
    expect(rotatedToken).not.toBe(auth.refreshToken);

    // Reusing old token1 triggers reuse detection and revokes the entire family
    const reuseAttempt = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(reuseAttempt.status).toBe(401);
    expect(reuseAttempt.body.error).toMatch(/reuse detected/i);

    // Now even the newer rotated token2 must fail because the family was revoked
    const afterRevoke = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", [
        `${REFRESH_COOKIE_NAME}=${rotatedToken}`,
        `${CSRF_COOKIE_NAME}=${auth.csrfToken}`
      ])
      .set("X-CSRF-Token", auth.csrfToken);

    expect(afterRevoke.status).toBe(401);
  });
});

describe("Role protection", () => {
  it("blocks regular users from admin endpoints and allows admins", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });

    const userAuth = await seedAuthCookies(store, "user");
    const adminAuth = await seedAuthCookies(store, "admin");

    const userList = await request(app)
      .get("/api/admin/puzzles")
      .set("Cookie", userAuth.cookieHeader);
    expect(userList.status).toBe(403);

    const userCreate = await request(app)
      .post("/api/admin/puzzles")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", userAuth.cookieHeader)
      .set("X-CSRF-Token", userAuth.csrfToken)
      .send({ emojis: "🚢🧊", tmdbId: 597, title: "Titanic", year: 1997 });
    expect(userCreate.status).toBe(403);

    const adminCreate = await request(app)
      .post("/api/admin/puzzles")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", adminAuth.cookieHeader)
      .set("X-CSRF-Token", adminAuth.csrfToken)
      .send({ emojis: "🚢🧊", tmdbId: 597, title: "Titanic", year: 1997 });
    expect(adminCreate.status).toBe(201);
    expect(adminCreate.body.puzzle.tmdbId).toBe(597);

    const adminList = await request(app)
      .get("/api/admin/puzzles")
      .set("Cookie", adminAuth.cookieHeader);
    expect(adminList.status).toBe(200);
    expect(adminList.body.puzzles).toHaveLength(1);
  });
});

describe("Leaderboard caching", () => {
  it("returns X-Cache MISS then HIT and increments Redis hit/miss counters", async () => {
    const store = new FakeAppStore();
    const cache = new InMemoryCacheClient();
    const app = createApp({
      config: makeConfig(),
      store,
      cache
    });

    const auth = await seedAuthCookies(store, "user");

    const first = await request(app)
      .get("/api/leaderboard")
      .set("Cookie", auth.cookieHeader);
    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");
    expect(first.body.cache).toMatchObject({ status: "MISS", hits: 0, misses: 1 });

    const second = await request(app)
      .get("/api/leaderboard")
      .set("Cookie", auth.cookieHeader);
    expect(second.status).toBe(200);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.body.cache).toMatchObject({ status: "HIT", hits: 1, misses: 1 });
  });

  it("invalidates leaderboard cache when a game completes", async () => {
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    const cache = new InMemoryCacheClient();
    const app = createApp({
      config: makeConfig(),
      store,
      cache
    });

    const auth = await seedAuthCookies(store, "user");

    // Warm the cache: MISS -> HIT
    const miss1 = await request(app).get("/api/leaderboard").set("Cookie", auth.cookieHeader);
    expect(miss1.headers["x-cache"]).toBe("MISS");
    const hit1 = await request(app).get("/api/leaderboard").set("Cookie", auth.cookieHeader);
    expect(hit1.headers["x-cache"]).toBe("HIT");

    // Play all 10 questions correctly to finish the game
    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    const gameId = startRes.body.game.id as string;
    const stored = await store.getGameWithQuestions(gameId);

    for (let i = 0; i < stored!.questions.length; i += 1) {
      const q = stored!.questions[i]!;
      const guessRes = await request(app)
        .post(`/api/games/${gameId}/guess`)
        .set("Origin", APP_ORIGIN)
        .set("Cookie", auth.cookieHeader)
        .set("X-CSRF-Token", auth.csrfToken)
        .send({ tmdbId: q.tmdbId });
      expect(guessRes.status).toBe(200);

      if (i < stored!.questions.length - 1) {
        const nextRes = await request(app)
          .post(`/api/games/${gameId}/next`)
          .set("Origin", APP_ORIGIN)
          .set("Cookie", auth.cookieHeader)
          .set("X-CSRF-Token", auth.csrfToken);
        expect(nextRes.status).toBe(200);
      }
    }

    // Cache should be invalidated after completion -> MISS with the new score
    const afterGame = await request(app)
      .get("/api/leaderboard")
      .set("Cookie", auth.cookieHeader);
    expect(afterGame.headers["x-cache"]).toBe("MISS");
    expect(afterGame.body.entries).toHaveLength(1);
    expect(afterGame.body.entries[0].bestScore).toBeGreaterThan(0);
  });
});

describe("Google OIDC flow & role assignment", () => {
  it("initiates PKCE S256 flow and assigns admin role from ADMIN_EMAILS", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      googleClient: {
        async exchangeCode() {
          return { idToken: "mock-id-token" };
        },
        async verifyIdToken() {
          return {
            sub: "google-admin-123",
            email: "admin@example.com",
            name: "Admin Person",
            pictureUrl: null,
            emailVerified: true
          };
        }
      }
    });

    const start = await request(app).get("/api/auth/google/start");
    expect(start.status).toBe(302);
    const redirectUrl = new URL(start.headers.location);
    expect(redirectUrl.origin).toBe("https://accounts.google.com");
    expect(redirectUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(redirectUrl.searchParams.get("code_challenge")).toBeTruthy();
    const state = redirectUrl.searchParams.get("state")!;
    const oidcCookie = extractCookie(start.headers["set-cookie"], OIDC_COOKIE_NAME);
    expect(oidcCookie).toBeTruthy();

    // Tampered state is rejected without issuing auth cookies
    const badState = await request(app)
      .get("/api/auth/google/callback?code=abc&state=wrong-state")
      .set("Cookie", [`${OIDC_COOKIE_NAME}=${oidcCookie}`]);
    expect(badState.status).toBe(302);
    expect(badState.headers.location).toContain("error=oauth_invalid_state");
    expect(extractCookie(badState.headers["set-cookie"], ACCESS_COOKIE_NAME)).toBeNull();

    // Valid state completes login and sets HttpOnly SameSite=Lax cookies
    const good = await request(app)
      .get(`/api/auth/google/callback?code=abc&state=${encodeURIComponent(state)}`)
      .set("Cookie", [`${OIDC_COOKIE_NAME}=${oidcCookie}`]);
    expect(good.status).toBe(302);
    expect(good.headers.location).toBe(`${APP_ORIGIN}/`);

    const setCookies = good.headers["set-cookie"] as unknown as string[];
    const accessLine = setCookies.find((c) => c.startsWith(`${ACCESS_COOKIE_NAME}=`));
    const refreshLine = setCookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`));
    expect(accessLine).toContain("HttpOnly");
    expect(accessLine).toContain("SameSite=Lax");
    expect(refreshLine).toContain("HttpOnly");
    expect(refreshLine).toContain("SameSite=Lax");

    const accessToken = extractCookie(setCookies, ACCESS_COOKIE_NAME)!;
    const me = await request(app)
      .get("/api/auth/me")
      .set("Cookie", [`${ACCESS_COOKIE_NAME}=${accessToken}`]);
    expect(me.status).toBe(200);
    expect(me.body.user.role).toBe("admin");
  });
});

describe("Game failure, duplicate guess, and malformed JSON handling", () => {
  it("rejects duplicate wrong guesses and reveals answer after 3 wrong tries", async () => {
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });
    const auth = await seedAuthCookies(store, "user");

    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    const gameId = startRes.body.game.id as string;
    const stored = await store.getGameWithQuestions(gameId);
    const firstQuestion = stored!.questions[0]!;

    const wrong1 = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: 900001 });
    expect(wrong1.status).toBe(200);
    expect(wrong1.body.attemptsRemaining).toBe(2);

    const dup = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: 900001 });
    expect(dup.status).toBe(400);

    const wrong2 = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: 900002 });
    expect(wrong2.body.attemptsRemaining).toBe(1);
    expect(wrong2.body.answer).toBeUndefined();

    const wrong3 = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: 900003 });
    expect(wrong3.body.questionStatus).toBe("failed");
    expect(wrong3.body.scoreAwarded).toBe(0);
    expect(wrong3.body.answer.tmdbId).toBe(firstQuestion.tmdbId);
  });

  it("returns 400 for malformed JSON bodies", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });
    const auth = await seedAuthCookies(store, "user");

    const res = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .set("Content-Type", "application/json")
      .send("{not valid json");

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid JSON/i);
  });
});

describe("Shared 180s active-play timer, skip, hints, and poster reveal", () => {
  it("pauses the 180s timer during reveal, exposes puzzle hints, and supports immediate skip", async () => {
    let currentTime = new Date("2026-01-01T12:00:00.000Z");
    const store = new FakeAppStore();
    for (let i = 1; i <= 10; i += 1) {
      await store.createPuzzle(
        {
          emojis: `🎬${i}`,
          tmdbId: 2000 + i,
          title: `Franchise Film ${i}`,
          year: 2000 + i,
          posterPath: null,
          hint: `Part ${i} (200${i})`,
          active: true
        },
        "admin-seed"
      );
    }

    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      tmdb: {
        async searchMovies() {
          return [];
        },
        async getMoviePoster(tmdbId) {
          return `/fallback-${tmdbId}.jpg`;
        }
      },
      now: () => currentTime
    });

    const auth = await seedAuthCookies(store, "user");
    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(startRes.status).toBe(201);
    expect(startRes.body.game.remainingSeconds).toBe(180);
    expect(startRes.body.game.timerRunning).toBe(true);
    expect(startRes.body.currentQuestion.hint).toMatch(/^Part \d+/);

    const gameId = startRes.body.game.id as string;
    const stored = await store.getGameWithQuestions(gameId);
    const q0 = stored!.questions[0]!;

    // Solve puzzle 0 after 10s -> 170s remaining on game timer, paused during reveal
    currentTime = new Date("2026-01-01T12:00:10.000Z");
    const guessRes = await request(app)
      .post(`/api/games/${gameId}/guess`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken)
      .send({ tmdbId: q0.tmdbId });

    expect(guessRes.status).toBe(200);
    expect(guessRes.body.correct).toBe(true);
    expect(guessRes.body.scoreAwarded).toBe(160);
    expect(guessRes.body.gameRemainingSeconds).toBe(170);
    expect(guessRes.body.answer.posterPath).toBe(`/fallback-${q0.tmdbId}.jpg`);

    // 20s passes while paused on reveal card -> remainingSeconds must stay 170 on next
    currentTime = new Date("2026-01-01T12:00:30.000Z");
    const nextRes = await request(app)
      .post(`/api/games/${gameId}/next`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(nextRes.status).toBe(200);
    expect(nextRes.body.currentQuestion.index).toBe(1);
    expect(nextRes.body.game.remainingSeconds).toBe(170);
    expect(nextRes.body.game.timerRunning).toBe(true);

    // Spend 5s on puzzle 1 then skip -> immediately advances to puzzle 2 with 165s left
    currentTime = new Date("2026-01-01T12:00:35.000Z");
    const skipRes = await request(app)
      .post(`/api/games/${gameId}/skip`)
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(skipRes.status).toBe(200);
    expect(skipRes.body.currentQuestion.index).toBe(2);
    expect(skipRes.body.game.remainingSeconds).toBe(165);
    expect(skipRes.body.game.timerRunning).toBe(true);
    expect(skipRes.body.questions[1].status).toBe("skipped");
    expect(skipRes.body.questions[1].scoreAwarded).toBe(0);
    expect(skipRes.body.questions[1].answer.tmdbId).toBe(stored!.questions[1]!.tmdbId);
  });
});

describe("Admin TMDB discover, bulk import, rate limiting, and health checks", () => {
  it("discovers popular TMDB movies, flags existing ones, and bulk-imports selected rows", async () => {
    const store = new FakeAppStore();
    const adminAuth = await seedAuthCookies(store, "admin");
    await store.createPuzzle(
      { emojis: "🚢🧊", tmdbId: 597, title: "Titanic", year: 1997, active: true },
      adminAuth.userId
    );

    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      tmdb: {
        async searchMovies() {
          return [];
        },
        async discoverPopularMovies() {
          return [
            {
              tmdbId: 597,
              title: "Titanic",
              year: "1997",
              posterPath: "/titanic.jpg",
              overview: "Ship"
            },
            {
              tmdbId: 155,
              title: "The Dark Knight",
              year: "2008",
              posterPath: "/tdk.jpg",
              overview: "Batman"
            }
          ];
        }
      }
    });

    const userAuth = await seedAuthCookies(store, "user");
    const forbidden = await request(app)
      .get("/api/admin/tmdb/discover")
      .set("Cookie", userAuth.cookieHeader);
    expect(forbidden.status).toBe(403);

    const discoverRes = await request(app)
      .get("/api/admin/tmdb/discover?page=1")
      .set("Cookie", adminAuth.cookieHeader);
    expect(discoverRes.status).toBe(200);
    expect(discoverRes.body.results).toHaveLength(2);
    expect(discoverRes.body.results[0]).toMatchObject({ tmdbId: 597, alreadyAdded: true });
    expect(discoverRes.body.results[1]).toMatchObject({ tmdbId: 155, alreadyAdded: false });

    const bulkRes = await request(app)
      .post("/api/admin/puzzles/bulk")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", adminAuth.cookieHeader)
      .set("X-CSRF-Token", adminAuth.csrfToken)
      .send({
        puzzles: [
          { emojis: "🚢🧊", tmdbId: 597, title: "Titanic", year: 1997 },
          {
            emojis: "🦇🃏🌃",
            tmdbId: 155,
            title: "The Dark Knight",
            year: 2008,
            posterPath: "/tdk.jpg"
          }
        ]
      });

    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.createdCount).toBe(1);
    expect(bulkRes.body.puzzles[0].tmdbId).toBe(155);
  });

  it("rate limits movie search and reports DB/cache checks on /api/health", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      tmdb: {
        async searchMovies() {
          return [{ tmdbId: 597, title: "Titanic", year: "1997", posterPath: null }];
        }
      },
      rateLimitSearchMax: 2
    });

    const health = await request(app).get("/api/health");
    expect(health.status).toBe(200);
    expect(health.body.checks).toEqual({ db: "ok", cache: "ok" });

    const auth = await seedAuthCookies(store, "user");
    const r1 = await request(app).get("/api/movies/search?q=ti").set("Cookie", auth.cookieHeader);
    const r2 = await request(app).get("/api/movies/search?q=ti").set("Cookie", auth.cookieHeader);
    const r3 = await request(app).get("/api/movies/search?q=ti").set("Cookie", auth.cookieHeader);

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
  });
});

describe("Normalized title matching for same-name remakes and genre visibility", () => {
  it("accepts a same-title remake when no hint is set, enforces strict TMDB ID when hint is set, and exposes genre", async () => {
    const store = new FakeAppStore();
    // 9 unhinted Lion King-like puzzles + 1 hinted Toy Story-like puzzle
    await store.createPuzzle(
      {
        emojis: "🦁👑🌅🐗",
        tmdbId: 8587,
        title: "The Lion King",
        year: 1994,
        posterPath: "/lion-1994.jpg",
        hint: null,
        genre: "Animation",
        active: true
      },
      "admin"
    );
    for (let i = 1; i <= 9; i += 1) {
      await store.createPuzzle(
        {
          emojis: `🤠${i}`,
          tmdbId: 5000 + i,
          title: `Toy Story ${i}`,
          year: 1995 + i,
          posterPath: `/ts-${i}.jpg`,
          hint: `Part ${i}`,
          genre: "Animation",
          active: true
        },
        "admin"
      );
    }

    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      tmdb: {
        async searchMovies() {
          return [];
        },
        async getMovieTitles(tmdbId) {
          if (tmdbId === 420818) {
            // 2019 remake of The Lion King
            return { title: "The Lion King", originalTitle: "The Lion King" };
          }
          if (tmdbId === 999001) {
            // A different sequel title
            return { title: "Toy Story 1 Part 2", originalTitle: "Toy Story 1 Part 2" };
          }
          return null;
        }
      }
    });

    const auth = await seedAuthCookies(store, "user");
    const startRes = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);

    expect(startRes.status).toBe(201);
    expect(startRes.body.currentQuestion.genre).toBe("Animation");

    const gameId = startRes.body.game.id as string;
    const stored = await store.getGameWithQuestions(gameId);

    // Advance via skip until we hit the unhinted Lion King (tmdbId 8587) vs a hinted puzzle
    let safety = 0;
    while (safety < 10) {
      safety += 1;
      const currentState = await request(app)
        .get(`/api/games/${gameId}`)
        .set("Cookie", auth.cookieHeader);
      const qIdx = currentState.body.currentQuestion.index as number;
      const currentStored = stored!.questions[qIdx]!;

      if (currentStored.tmdbId === 8587) {
        // Guessing 2019 remake ID 420818 should match because hint is null and title normalizes identically
        const remakeGuess = await request(app)
          .post(`/api/games/${gameId}/guess`)
          .set("Origin", APP_ORIGIN)
          .set("Cookie", auth.cookieHeader)
          .set("X-CSRF-Token", auth.csrfToken)
          .send({ tmdbId: 420818 });
        expect(remakeGuess.status).toBe(200);
        expect(remakeGuess.body.correct).toBe(true);
        break;
      }

      // On a hinted puzzle, mismatched tmdbId 999001 must stay incorrect
      if (currentStored.hint) {
        const wrongPartGuess = await request(app)
          .post(`/api/games/${gameId}/guess`)
          .set("Origin", APP_ORIGIN)
          .set("Cookie", auth.cookieHeader)
          .set("X-CSRF-Token", auth.csrfToken)
          .send({ tmdbId: 999001 });
        expect(wrongPartGuess.status).toBe(200);
        expect(wrongPartGuess.body.correct).toBe(false);
      }

      await request(app)
        .post(`/api/games/${gameId}/skip`)
        .set("Origin", APP_ORIGIN)
        .set("Cookie", auth.cookieHeader)
        .set("X-CSRF-Token", auth.csrfToken);
    }
  });
});

describe("Performance caching and auth rate-limit scoping", () => {
  it("caches TMDB search results in Redis across case/whitespace variants", async () => {
    const store = new FakeAppStore();
    let searchCalls = 0;
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      tmdb: {
        async searchMovies(query) {
          searchCalls += 1;
          return [{ tmdbId: 27205, title: query.trim(), year: "2010", posterPath: "/inc.jpg" }];
        }
      }
    });

    const auth = await seedAuthCookies(store, "user");

    const first = await request(app)
      .get("/api/movies/search?q=Inception")
      .set("Cookie", auth.cookieHeader);
    expect(first.status).toBe(200);
    expect(first.headers["x-cache"]).toBe("MISS");
    expect(searchCalls).toBe(1);

    const second = await request(app)
      .get("/api/movies/search?q=%20inception%20")
      .set("Cookie", auth.cookieHeader);
    expect(second.status).toBe(200);
    expect(second.headers["x-cache"]).toBe("HIT");
    expect(second.body.results).toEqual(first.body.results);
    expect(searchCalls).toBe(1);
  });

  it("caches active puzzles across game starts and invalidates on admin puzzle changes", async () => {
    const store = new FakeAppStore();
    store.seedPuzzles(12);
    let listActiveCalls = 0;
    const origListActive = store.listActivePuzzles.bind(store);
    store.listActivePuzzles = async () => {
      listActiveCalls += 1;
      return origListActive();
    };

    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient()
    });

    const userAuth = await seedAuthCookies(store, "user");
    const adminAuth = await seedAuthCookies(store, "admin");

    const g1 = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", userAuth.cookieHeader)
      .set("X-CSRF-Token", userAuth.csrfToken);
    expect(g1.status).toBe(201);
    expect(listActiveCalls).toBe(1);

    const g2 = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", userAuth.cookieHeader)
      .set("X-CSRF-Token", userAuth.csrfToken);
    expect(g2.status).toBe(201);
    expect(listActiveCalls).toBe(1);

    // Admin adds a new puzzle -> invalidates active puzzle cache
    const created = await request(app)
      .post("/api/admin/puzzles")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", adminAuth.cookieHeader)
      .set("X-CSRF-Token", adminAuth.csrfToken)
      .send({ emojis: "🦁👑", tmdbId: 8587, title: "The Lion King", year: 1994 });
    expect(created.status).toBe(201);

    const g3 = await request(app)
      .post("/api/games")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", userAuth.cookieHeader)
      .set("X-CSRF-Token", userAuth.csrfToken);
    expect(g3.status).toBe(201);
    expect(listActiveCalls).toBe(2);
  });

  it("exempts /api/auth/me and /api/auth/csrf from the strict auth rate limit", async () => {
    const store = new FakeAppStore();
    const app = createApp({
      config: makeConfig(),
      store,
      cache: new InMemoryCacheClient(),
      rateLimitAuthMax: 1
    });

    const auth = await seedAuthCookies(store, "user");

    // Repeated /csrf and /me calls must never hit 429
    for (let i = 0; i < 4; i += 1) {
      const csrf = await request(app).get("/api/auth/csrf");
      const me = await request(app).get("/api/auth/me").set("Cookie", auth.cookieHeader);
      expect(csrf.status).toBe(200);
      expect(me.status).toBe(200);
    }

    // Mutating/OAuth auth endpoints like /refresh are still rate limited
    const r1 = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    const r2 = await request(app)
      .post("/api/auth/refresh")
      .set("Origin", APP_ORIGIN)
      .set("Cookie", auth.cookieHeader)
      .set("X-CSRF-Token", auth.csrfToken);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(429);
  });
});
