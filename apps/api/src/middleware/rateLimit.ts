import type { Request, RequestHandler } from "express";
import type { CacheClient } from "../services/cache.js";

export interface RateLimitOptions {
  cache: CacheClient;
  prefix: string;
  maxRequests: number;
  windowSeconds: number;
  keyGenerator?: (req: Request) => string;
  skip?: (req: Request) => boolean;
}

/**
 * Fixed-window rate limiter backed by CacheClient (Upstash Redis in prod,
 * in-memory fallback in tests/local without Redis). Fails open on cache errors.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const { cache, prefix, maxRequests, windowSeconds, keyGenerator, skip } = options;

  return async (req, res, next) => {
    if (maxRequests <= 0 || skip?.(req)) {
      next();
      return;
    }

    const identity = keyGenerator
      ? keyGenerator(req)
      : req.user?.id ?? req.ip ?? "anonymous";
    const key = `ratelimit:${prefix}:${identity}`;

    try {
      const count = await cache.incrWithWindow(key, windowSeconds);
      if (count > maxRequests) {
        res.setHeader("Retry-After", String(windowSeconds));
        res.status(429).json({ error: "Too many requests. Please slow down." });
        return;
      }
    } catch (error) {
      console.warn("Rate limiter bypassed due to cache error:", error);
    }

    next();
  };
}
