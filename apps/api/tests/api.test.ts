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

  it("times out an expired puzzle on the server with 0 points", async () => {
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

    // Jump past 30s
    currentTime = new Date("2026-01-01T12:00:31.000Z");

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
    expect(lateGuess.body.answer.tmdbId).toBe(firstQuestion.tmdbId);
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
