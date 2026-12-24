import type { RequestHandler } from "express";
import type { AuthUser } from "@emoji-movie-quiz/shared";
import { ACCESS_COOKIE_NAME, verifyAccessToken } from "../services/tokens.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export function requireAuth(accessTokenSecret: string): RequestHandler {
  return async (req, res, next) => {
    const token = req.cookies?.[ACCESS_COOKIE_NAME];
    if (typeof token !== "string" || token.length === 0) {
      res.status(401).json({ error: "Authentication required" });
      return;
    }

    try {
      const payload = await verifyAccessToken(token, accessTokenSecret);
      req.user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name,
        pictureUrl: payload.pictureUrl,
        role: payload.role
      };
      next();
    } catch {
      res.status(401).json({ error: "Invalid or expired access token" });
    }
  };
}
