import { Router } from "express";
import {
  PuzzleAdminCreateSchema,
  PuzzleAdminUpdateSchema,
  UuidParamSchema
} from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import type { AppStore } from "../store.js";

export function createAdminRouter(params: { getStore: () => AppStore }): Router {
  const router = Router();
  const { getStore } = params;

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

      res.json({ ok: true });
    })
  );

  return router;
}
