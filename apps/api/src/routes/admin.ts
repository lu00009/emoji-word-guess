import { Router } from "express";
import {
  PuzzleAdminBulkCreateSchema,
  PuzzleAdminCreateSchema,
  PuzzleAdminUpdateSchema,
  UuidParamSchema,
  type DiscoverMovieCandidate
} from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import { ACTIVE_PUZZLES_CACHE_KEY, type CacheClient } from "../services/cache.js";
import type { TmdbService } from "../services/tmdb.js";
import type { AppStore } from "../store.js";

export function createAdminRouter(params: {
  getStore: () => AppStore;
  cache?: CacheClient;
  tmdb?: TmdbService;
}): Router {
  const router = Router();
  const { getStore, cache, tmdb } = params;

  const invalidateActivePuzzles = async () => {
    if (!cache) return;
    try {
      await cache.del(ACTIVE_PUZZLES_CACHE_KEY);
    } catch {
      // Non-blocking cache invalidation
    }
  };

  router.get(
    "/tmdb/discover",
    asyncHandler(async (req, res) => {
      if (!tmdb?.discoverPopularMovies) {
        res.status(503).json({ error: "TMDB discovery is not configured" });
        return;
      }

      const rawPage = Number.parseInt(String(req.query.page ?? "1"), 10);
      const page = Number.isFinite(rawPage) && rawPage > 0 ? Math.min(rawPage, 50) : 1;

      try {
        const [candidates, existing] = await Promise.all([
          tmdb.discoverPopularMovies(page),
          getStore().listAllPuzzles()
        ]);
        const existingIds = new Set(existing.map((p) => p.tmdbId));
        const results: DiscoverMovieCandidate[] = candidates.map((movie) => ({
          ...movie,
          alreadyAdded: existingIds.has(movie.tmdbId)
        }));
        res.json({ page, results });
      } catch (error) {
        const message = error instanceof Error ? error.message : "TMDB discover failed";
        if (message.includes("not configured")) {
          res.status(503).json({ error: message });
          return;
        }
        res.status(502).json({ error: "Movie discovery service is temporarily unavailable" });
      }
    })
  );

  router.post(
    "/puzzles/bulk",
    asyncHandler(async (req, res) => {
      const parsed = PuzzleAdminBulkCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid bulk puzzle payload", details: parsed.error.flatten() });
        return;
      }

      const store = getStore();
      const created = await store.createPuzzlesBulk(parsed.data.puzzles, req.user!.id);
      if (created.length > 0) {
        await invalidateActivePuzzles();
      }
      res.status(201).json({ puzzles: created, createdCount: created.length });
    })
  );

  router.get(
    "/puzzles",
    asyncHandler(async (_req, res) => {
      const store = getStore();
      const puzzles = await store.listAllPuzzles();
      res.json({ puzzles });
    })
  );

  router.post(
    "/puzzles",
    asyncHandler(async (req, res) => {
      const parsed = PuzzleAdminCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid puzzle payload", details: parsed.error.flatten() });
        return;
      }

      try {
        const store = getStore();
        const puzzle = await store.createPuzzle(parsed.data, req.user!.id);
        await invalidateActivePuzzles();
        res.status(201).json({ puzzle });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message.includes("unique") || message.includes("duplicate")) {
          res.status(409).json({ error: "A puzzle with that TMDB ID already exists" });
          return;
        }
        throw error;
      }
    })
  );

  router.put(
    "/puzzles/:id",
    asyncHandler(async (req, res) => {
      const parsedId = UuidParamSchema.safeParse(req.params);
      if (!parsedId.success) {
        res.status(400).json({ error: "Invalid puzzle ID" });
        return;
      }

      const parsedBody = PuzzleAdminUpdateSchema.safeParse(req.body);
      if (!parsedBody.success) {
        res.status(400).json({ error: "Invalid puzzle update", details: parsedBody.error.flatten() });
        return;
      }

      try {
        const store = getStore();
        const puzzle = await store.updatePuzzle(parsedId.data.id, parsedBody.data);
        if (!puzzle) {
          res.status(404).json({ error: "Puzzle not found" });
          return;
        }
        await invalidateActivePuzzles();
        res.json({ puzzle });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (message.includes("unique") || message.includes("duplicate")) {
          res.status(409).json({ error: "A puzzle with that TMDB ID already exists" });
          return;
        }
        throw error;
      }
    })
  );

  router.delete(
    "/puzzles/:id",
    asyncHandler(async (req, res) => {
      const parsedId = UuidParamSchema.safeParse(req.params);
      if (!parsedId.success) {
        res.status(400).json({ error: "Invalid puzzle ID" });
        return;
      }

      const store = getStore();
      const deleted = await store.deletePuzzle(parsedId.data.id);
      if (!deleted) {
        res.status(404).json({ error: "Puzzle not found" });
        return;
      }

      await invalidateActivePuzzles();
      res.json({ ok: true });
    })
  );

  return router;
}
