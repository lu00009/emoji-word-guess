import { Router } from "express";
import { MovieSearchQuerySchema } from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import type { TmdbService } from "../services/tmdb.js";

export function createMoviesRouter(params: { tmdb: TmdbService }): Router {
  const router = Router();

  router.get(
    "/search",
    asyncHandler(async (req, res) => {
      const parsed = MovieSearchQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({ error: "Query must be between 2 and 100 characters" });
        return;
      }

      try {
        const results = await params.tmdb.searchMovies(parsed.data.q);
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
