import type { RequestHandler } from "express";
import {
  CSRF_COOKIE_NAME,
  generateOpaqueToken,
  safeEqualStrings
} from "../services/tokens.js";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export function ensureCsrfCookie(cookieSecure: boolean): RequestHandler {
  return (req, res, next) => {
    const existing = req.cookies?.[CSRF_COOKIE_NAME];
    if (typeof existing !== "string" || existing.length < 16) {
      const token = generateOpaqueToken(24);
      res.cookie(CSRF_COOKIE_NAME, token, {
        httpOnly: false,
        secure: cookieSecure,
        sameSite: "lax",
        path: "/",
        maxAge: 7 * 24 * 60 * 60 * 1000
      });
    }
    next();
  };
}

export function csrfProtection(allowedOrigin: string): RequestHandler {
  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const originHeader = req.get("origin");
    if (!originHeader || originHeader !== allowedOrigin) {
      res.status(403).json({ error: "Invalid or missing Origin header" });
      return;
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerToken = req.get("x-csrf-token");

    if (
      typeof cookieToken !== "string" ||
      cookieToken.length < 16 ||
      typeof headerToken !== "string" ||
      !safeEqualStrings(cookieToken, headerToken)
    ) {
      res.status(403).json({ error: "Invalid or missing CSRF token" });
      return;
    }

    next();
  };
}
