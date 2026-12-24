import { randomUUID } from "node:crypto";
import { Router, type Response } from "express";
import type { AuthUser, UserRole } from "@emoji-movie-quiz/shared";
import type { EnvConfig } from "../config.js";
import type { AppStore } from "../store.js";
import { asyncHandler } from "../middleware/async.js";
import { requireAuth } from "../middleware/auth.js";
import {
  ACCESS_COOKIE_NAME,
  ACCESS_TOKEN_TTL_SECONDS,
  CSRF_COOKIE_NAME,
  OIDC_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  REFRESH_TOKEN_TTL_MS,
  buildGoogleAuthUrl,
  createOidcFlowState,
  generateOpaqueToken,
  hashToken,
  safeEqualStrings,
  signAccessToken,
  signOidcCookie,
  verifyGoogleIdToken,
  verifyOidcCookie,
  type VerifiedGoogleIdToken
} from "../services/tokens.js";

export interface GoogleOidcClient {
  exchangeCode(params: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<{ idToken: string }>;
  verifyIdToken(idToken: string, expectedNonce: string): Promise<VerifiedGoogleIdToken>;
}

export function createDefaultGoogleOidcClient(config: EnvConfig): GoogleOidcClient {
  return {
    async exchangeCode({ code, codeVerifier, redirectUri }) {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        redirect_uri: redirectUri,
        code_verifier: codeVerifier
      });

      const response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body
      });

      if (!response.ok) {
        throw new Error(`Google token exchange failed (${response.status})`);
      }

      const data = (await response.json()) as { id_token?: string };
      if (!data.id_token) {
        throw new Error("Google token response missing id_token");
      }

      return { idToken: data.id_token };
    },
    verifyIdToken(idToken, expectedNonce) {
      return verifyGoogleIdToken(idToken, config.googleClientId, expectedNonce);
    }
  };
}

function setAuthCookies(
  res: Response,
  config: EnvConfig,
  accessToken: string,
  refreshToken: string
) {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/",
    maxAge: ACCESS_TOKEN_TTL_SECONDS * 1000
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/api/auth",
    maxAge: REFRESH_TOKEN_TTL_MS
  });
}

function clearAuthCookies(res: Response, config: EnvConfig) {
  res.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/"
  });

  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "lax",
    path: "/api/auth"
  });
}

function resolveRole(email: string, adminEmails: Set<string>): UserRole {
  return adminEmails.has(email.toLowerCase()) ? "admin" : "user";
}

export function createAuthRouter(params: {
  config: EnvConfig;
  getStore: () => AppStore;
  googleClient?: GoogleOidcClient;
}): Router {
  const router = Router();
  const { config, getStore } = params;
  const googleClient = params.googleClient ?? createDefaultGoogleOidcClient(config);

  router.get("/csrf", (req, res) => {
    const existing = req.cookies?.[CSRF_COOKIE_NAME];
    const token =
      typeof existing === "string" && existing.length >= 16
        ? existing
        : generateOpaqueToken(24);

    res.cookie(CSRF_COOKIE_NAME, token, {
      httpOnly: false,
      secure: config.cookieSecure,
      sameSite: "lax",
      path: "/",
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    res.json({ csrfToken: token });
  });

  router.get(
    "/google/start",
    asyncHandler(async (_req, res) => {
    if (!config.googleClientId || !config.googleClientSecret || !config.accessTokenSecret) {
      res.status(503).json({ error: "Google OAuth is not configured on the server" });
      return;
    }

    const flow = createOidcFlowState();
    const oidcCookie = await signOidcCookie(
      {
        state: flow.state,
        nonce: flow.nonce,
        codeVerifier: flow.codeVerifier
      },
      config.accessTokenSecret
    );

    res.cookie(OIDC_COOKIE_NAME, oidcCookie, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "lax",
      path: "/api/auth/google/callback",
      maxAge: 10 * 60 * 1000
    });

    const redirectUri = `${config.appOrigin}/api/auth/google/callback`;
    const authUrl = buildGoogleAuthUrl({
      clientId: config.googleClientId,
      redirectUri,
      state: flow.state,
      nonce: flow.nonce,
      codeChallenge: flow.codeChallenge
    });

    res.redirect(302, authUrl);
    })
  );

  router.get(
    "/google/callback",
    asyncHandler(async (req, res) => {
    const clearOidcCookie = () => {
      res.clearCookie(OIDC_COOKIE_NAME, {
        httpOnly: true,
        secure: config.cookieSecure,
        sameSite: "lax",
        path: "/api/auth/google/callback"
      });
    };

    try {
      if (typeof req.query.error === "string") {
        clearOidcCookie();
        res.redirect(302, `${config.appOrigin}/login?error=oauth_cancelled`);
        return;
      }

      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const oidcToken = req.cookies?.[OIDC_COOKIE_NAME];

      if (!code || !state || typeof oidcToken !== "string") {
        clearOidcCookie();
        res.redirect(302, `${config.appOrigin}/login?error=oauth_missing_params`);
        return;
      }

      const flow = await verifyOidcCookie(oidcToken, config.accessTokenSecret);
      clearOidcCookie();

      if (!safeEqualStrings(state, flow.state)) {
        res.redirect(302, `${config.appOrigin}/login?error=oauth_invalid_state`);
        return;
      }

      const redirectUri = `${config.appOrigin}/api/auth/google/callback`;
      const { idToken } = await googleClient.exchangeCode({
        code,
        codeVerifier: flow.codeVerifier,
        redirectUri
      });
      const identity = await googleClient.verifyIdToken(idToken, flow.nonce);

      const store = getStore();
      const user: AuthUser = await store.upsertUserFromGoogle({
        googleSub: identity.sub,
        email: identity.email,
        name: identity.name,
        pictureUrl: identity.pictureUrl,
        role: resolveRole(identity.email, config.adminEmails)
      });

      const refreshToken = generateOpaqueToken(32);
      const refreshHash = hashToken(refreshToken);
      const familyId = randomUUID();
      await store.createRefreshToken({
        userId: user.id,
        familyId,
        tokenHash: refreshHash,
        expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS)
      });

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          email: user.email,
          name: user.name,
          pictureUrl: user.pictureUrl,
          role: user.role
        },
        config.accessTokenSecret
      );

      setAuthCookies(res, config, accessToken, refreshToken);
      res.redirect(302, `${config.appOrigin}/`);
    } catch (error) {
      console.error("Google OIDC callback failed:", error);
      clearOidcCookie();
      res.redirect(302, `${config.appOrigin}/login?error=oauth_failed`);
    }
    })
  );

  router.post(
    "/refresh",
    asyncHandler(async (req, res) => {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawRefresh !== "string" || rawRefresh.length < 16) {
      clearAuthCookies(res, config);
      res.status(401).json({ error: "Missing refresh token" });
      return;
    }

    const store = getStore();
    const tokenHash = hashToken(rawRefresh);
    const existing = await store.findRefreshTokenByHash(tokenHash);

    if (!existing) {
      clearAuthCookies(res, config);
      res.status(401).json({ error: "Invalid refresh token" });
      return;
    }

    if (existing.revokedAt !== null || existing.replacedById !== null) {
      await store.revokeRefreshTokenFamily(existing.familyId);
      clearAuthCookies(res, config);
      res.status(401).json({ error: "Refresh token reuse detected; session revoked" });
      return;
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      await store.revokeRefreshTokenFamily(existing.familyId);
      clearAuthCookies(res, config);
      res.status(401).json({ error: "Refresh token expired" });
      return;
    }

    const user = await store.getUserById(existing.userId);
    if (!user) {
      await store.revokeRefreshTokenFamily(existing.familyId);
      clearAuthCookies(res, config);
      res.status(401).json({ error: "User not found" });
      return;
    }

    const nextRefreshRaw = generateOpaqueToken(32);
    const nextRefreshRow = await store.createRefreshToken({
      userId: user.id,
      familyId: existing.familyId,
      tokenHash: hashToken(nextRefreshRaw),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS)
    });

    const consumed = await store.consumeRefreshToken(existing.id, nextRefreshRow.id);
    if (!consumed) {
      // Concurrent reuse detected
      await store.revokeRefreshTokenFamily(existing.familyId);
      clearAuthCookies(res, config);
      res.status(401).json({ error: "Refresh token reuse detected; session revoked" });
      return;
    }

    const accessToken = await signAccessToken(
      {
        sub: user.id,
        email: user.email,
        name: user.name,
        pictureUrl: user.pictureUrl,
        role: user.role
      },
      config.accessTokenSecret
    );

    setAuthCookies(res, config, accessToken, nextRefreshRaw);
    res.json({ user });
    })
  );

  router.post(
    "/logout",
    asyncHandler(async (req, res) => {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawRefresh === "string" && rawRefresh.length >= 16) {
      try {
        const store = getStore();
        const existing = await store.findRefreshTokenByHash(hashToken(rawRefresh));
        if (existing) {
          await store.revokeRefreshTokenFamily(existing.familyId);
        }
      } catch {
        // Always clear cookies even if store lookup fails
      }
    }

    clearAuthCookies(res, config);
    res.json({ ok: true });
    })
  );

  router.get("/me", requireAuth(config.accessTokenSecret), (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
