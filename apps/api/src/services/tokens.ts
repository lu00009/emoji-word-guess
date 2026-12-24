import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { SignJWT, createRemoteJWKSet, jwtVerify } from "jose";
import type { UserRole } from "@emoji-movie-quiz/shared";

export const ACCESS_COOKIE_NAME = "emq_access";
export const REFRESH_COOKIE_NAME = "emq_refresh";
export const CSRF_COOKIE_NAME = "emq_csrf";
export const OIDC_COOKIE_NAME = "emq_oidc";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

const GOOGLE_JWKS_URL = new URL("https://www.googleapis.com/oauth2/v3/certs");
const googleJwks = createRemoteJWKSet(GOOGLE_JWKS_URL);

export interface AccessTokenPayload {
  sub: string;
  email: string;
  name: string;
  pictureUrl: string | null;
  role: UserRole;
}

export interface VerifiedGoogleIdToken {
  sub: string;
  email: string;
  name: string;
  pictureUrl: string | null;
  emailVerified: boolean;
}

export interface OidcFlowState {
  state: string;
  nonce: string;
  codeVerifier: string;
}

export function generateOpaqueToken(byteLength = 32): string {
  return randomBytes(byteLength).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function createPkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = generateOpaqueToken(32);
  const codeChallenge = createHash("sha256")
    .update(codeVerifier, "ascii")
    .digest("base64url");
  return { codeVerifier, codeChallenge };
}

export function createOidcFlowState(): OidcFlowState & { codeChallenge: string } {
  const state = generateOpaqueToken(24);
  const nonce = generateOpaqueToken(24);
  const { codeVerifier, codeChallenge } = createPkcePair();
  return { state, nonce, codeVerifier, codeChallenge };
}

function getSecretKey(secret: string): Uint8Array {
  if (!secret || secret.length < 16) {
    throw new Error("ACCESS_TOKEN_SECRET must be at least 16 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
  ttlSeconds: number = ACCESS_TOKEN_TTL_SECONDS
): Promise<string> {
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    pictureUrl: payload.pictureUrl,
    role: payload.role
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretKey(secret));
}

export async function verifyAccessToken(
  token: string,
  secret: string
): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(secret), {
    algorithms: ["HS256"]
  });

  if (
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    typeof payload.name !== "string" ||
    (payload.role !== "user" && payload.role !== "admin")
  ) {
    throw new Error("Invalid access token payload");
  }

  return {
    sub: payload.sub,
    email: payload.email,
    name: payload.name,
    pictureUrl: typeof payload.pictureUrl === "string" ? payload.pictureUrl : null,
    role: payload.role
  };
}

export async function signOidcCookie(flow: OidcFlowState, secret: string): Promise<string> {
  return new SignJWT({
    state: flow.state,
    nonce: flow.nonce,
    codeVerifier: flow.codeVerifier
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(getSecretKey(secret));
}

export async function verifyOidcCookie(token: string, secret: string): Promise<OidcFlowState> {
  const { payload } = await jwtVerify(token, getSecretKey(secret), {
    algorithms: ["HS256"]
  });

  if (
    typeof payload.state !== "string" ||
    typeof payload.nonce !== "string" ||
    typeof payload.codeVerifier !== "string"
  ) {
    throw new Error("Invalid OIDC state cookie");
  }

  return {
    state: payload.state,
    nonce: payload.nonce,
    codeVerifier: payload.codeVerifier
  };
}

export async function verifyGoogleIdToken(
  idToken: string,
  clientId: string,
  expectedNonce: string
): Promise<VerifiedGoogleIdToken> {
  const { payload } = await jwtVerify(idToken, googleJwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: clientId
  });

  if (typeof payload.nonce !== "string" || !safeEqualStrings(payload.nonce, expectedNonce)) {
    throw new Error("Invalid OIDC nonce");
  }

  if (payload.email_verified !== true) {
    throw new Error("Google email is not verified");
  }

  if (typeof payload.sub !== "string" || typeof payload.email !== "string") {
    throw new Error("Missing required Google identity claims");
  }

  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    name:
      typeof payload.name === "string" && payload.name.trim().length > 0
        ? payload.name.trim()
        : payload.email.split("@")[0] ?? "Player",
    pictureUrl: typeof payload.picture === "string" ? payload.picture : null,
    emailVerified: true
  };
}

export function buildGoogleAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", params.state);
  url.searchParams.set("nonce", params.nonce);
  url.searchParams.set("code_challenge", params.codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}
