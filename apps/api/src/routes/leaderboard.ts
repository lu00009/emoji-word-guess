import { Router } from "express";
import {
  GAME_CONSTANTS,
  type LeaderboardEntry,
  type LeaderboardResponse
} from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import type { AppStore } from "../store.js";
import {
  LEADERBOARD_CACHE_KEY,
  LEADERBOARD_HITS_KEY,
  LEADERBOARD_MISSES_KEY,
  type CacheClient
} from "../services/cache.js";

export function createLeaderboardRouter(params: {
  getStore: () => AppStore;
  cache: CacheClient;
}): Router {
  const router = Router();
  const { getStore, cache } = params;

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const cached = await cache.get<LeaderboardEntry[]>(LEADERBOARD_CACHE_KEY);

      if (cached) {
        const [hits, misses] = await Promise.all([
          cache.incr(LEADERBOARD_HITS_KEY),
          cache.getNumber(LEADERBOARD_MISSES_KEY)
        ]);
        res.setHeader("X-Cache", "HIT");
        const payload: LeaderboardResponse = {
          entries: cached,
          cache: {
            status: "HIT",
            hits,
            misses,
            ttlSeconds: GAME_CONSTANTS.LEADERBOARD_CACHE_TTL_SECONDS
          }
        };
        res.json(payload);
        return;
      }

      const store = getStore();
      const entries = await store.getLeaderboard(25);
      const [, misses, hits] = await Promise.all([
        cache.set(
          LEADERBOARD_CACHE_KEY,
          entries,
          GAME_CONSTANTS.LEADERBOARD_CACHE_TTL_SECONDS
        ),
        cache.incr(LEADERBOARD_MISSES_KEY),
        cache.getNumber(LEADERBOARD_HITS_KEY)
      ]);

      res.setHeader("X-Cache", "MISS");
      const payload: LeaderboardResponse = {
        entries,
        cache: {
          status: "MISS",
          hits,
          misses,
          ttlSeconds: GAME_CONSTANTS.LEADERBOARD_CACHE_TTL_SECONDS
        }
      };
      res.json(payload);
    })
  );

  return router;
}
