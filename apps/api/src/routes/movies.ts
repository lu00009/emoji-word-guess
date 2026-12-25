import { Router } from "express";
import { MovieSearchQuerySchema, type MovieOption } from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import type { CacheClient } from "../services/cache.js";
import type { TmdbService } from "../services/tmdb.js";

const TMDB_SEARCH_TTL_SECONDS = 30 * 60;

export function createMoviesRouter(params: {
  tmdb: TmdbService;
  cache?: CacheClient;
}): Router {
  const router = Router();

  router.get(
    "/search",
    asyncHandler(async (req, res) => {
      const parsed = MovieSearchQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Query must be between 2 and 100 characters" });
        return;
      }

      const normalizedQuery = parsed.data.q.trim().toLowerCase().replace(/\s+/g, " ");
      const cacheKey = `tmdb:search:${normalizedQuery}`;

      if (params.cache) {
        try {
          const cached = await params.cache.get<MovieOption[]>(cacheKey);
          if (cached) {
            res.setHeader("X-Cache", "HIT");
            res.json({ results: cached });
            return;
          }
        } catch {
          // Fail open on cache error
        }
      }

      try {
        const results = await params.tmdb.searchMovies(parsed.data.q);
        if (params.cache) {
          try {
            await params.cache.set(cacheKey, results, TMDB_SEARCH_TTL_SECONDS);
          } catch {
            // Non-blocking cache write
          }
        }
        res.setHeader("X-Cache", "MISS");
        res.json({ results });
      } catch (error) {
        const message = error instanceof Error ? error.message : "TMDB lookup failed";
        if (message.includes("not configured")) {
          res.status(503).json({ error: message });
          return;
        }
        res.status(502).json({ error: "Movie search service is temporarily unavailable" });
      }
    })
  );

  return router;
}
