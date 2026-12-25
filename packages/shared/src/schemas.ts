import { z } from "zod";

export const UserRoleSchema = z.enum(["user", "admin"]);

export const AuthUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().min(1),
  pictureUrl: z.string().url().nullable(),
  role: UserRoleSchema
});

export const MovieOptionSchema = z.object({
  tmdbId: z.number().int().positive(),
  title: z.string().min(1),
  year: z.string().max(4).nullable(),
  posterPath: z.string().nullable().optional()
});

export const MovieSearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(100)
});

export const GuessRequestSchema = z.object({
  tmdbId: z.number().int().positive()
});

export const PuzzleAdminCreateSchema = z.object({
  emojis: z.string().trim().min(1).max(64),
  tmdbId: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  year: z.number().int().min(1888).max(2100).nullable().optional(),
  posterPath: z.string().trim().max(300).nullable().optional(),
  hint: z.string().trim().max(120).nullable().optional(),
  genre: z.string().trim().max(40).nullable().optional(),
  active: z.boolean().optional().default(true)
});

export const PuzzleAdminUpdateSchema = PuzzleAdminCreateSchema.partial().refine(
  (value) => Object.keys(value).length > 0,
  { message: "At least one field must be provided" }
);

export const PuzzleAdminBulkCreateSchema = z.object({
  puzzles: z.array(PuzzleAdminCreateSchema).min(1).max(50)
});

export const UuidParamSchema = z.object({
  id: z.string().uuid()
});

export const GAME_CONSTANTS = {
  QUESTIONS_PER_GAME: 10,
  MAX_TRIES_PER_QUESTION: 3,
  SECONDS_PER_QUESTION: 30,
  GAME_DURATION_SECONDS: 180,
  BASE_CORRECT_POINTS: 100,
  POINTS_PER_SECOND_LEFT: 3,
  LEADERBOARD_CACHE_TTL_SECONDS: 60
} as const;
