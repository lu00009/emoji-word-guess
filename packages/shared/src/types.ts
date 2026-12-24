import type { z } from "zod";
import type {
  AuthUserSchema,
  GuessRequestSchema,
  MovieOptionSchema,
  PuzzleAdminCreateSchema,
  PuzzleAdminUpdateSchema,
  UserRoleSchema
} from "./schemas.js";

export type UserRole = z.infer<typeof UserRoleSchema>;
export type AuthUser = z.infer<typeof AuthUserSchema>;
export type MovieOption = z.infer<typeof MovieOptionSchema>;
export type GuessRequest = z.infer<typeof GuessRequestSchema>;
export type PuzzleAdminCreate = z.infer<typeof PuzzleAdminCreateSchema>;
export type PuzzleAdminUpdate = z.infer<typeof PuzzleAdminUpdateSchema>;

export interface RevealedAnswer {
  tmdbId: number;
  title: string;
  year: number | null;
}

export type QuestionStatus = "active" | "solved" | "failed" | "timeout";

export interface PublicGameQuestion {
  index: number;
  total: number;
  emojis: string;
  attemptsUsed: number;
  maxAttempts: number;
  remainingSeconds: number;
  durationSeconds: number;
  expiresAt: string;
  status: QuestionStatus;
  scoreAwarded: number;
  wrongGuesses: number[];
  answer?: RevealedAnswer;
}

export interface GameSummary {
  id: string;
  status: "in_progress" | "completed";
  score: number;
  totalQuestions: number;
  answeredCount: number;
  correctCount: number;
  startedAt: string;
  completedAt: string | null;
}

export interface GameStateResponse {
  game: GameSummary;
  currentQuestion: PublicGameQuestion | null;
  questions: Array<{
    index: number;
    emojis: string;
    status: QuestionStatus;
    attemptsUsed: number;
    scoreAwarded: number;
    answer?: RevealedAnswer;
  }>;
}

export interface GuessResultResponse {
  correct: boolean;
  questionStatus: QuestionStatus;
  attemptsUsed: number;
  attemptsRemaining: number;
  remainingSeconds: number;
  scoreAwarded: number;
  totalScore: number;
  answer?: RevealedAnswer;
  gameCompleted: boolean;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  pictureUrl: string | null;
  bestScore: number;
  gamesPlayed: number;
}

export interface CacheMeta {
  status: "HIT" | "MISS";
  hits: number;
  misses: number;
  ttlSeconds: number;
}

export interface LeaderboardResponse {
  entries: LeaderboardEntry[];
  cache: CacheMeta;
}

export interface AdminPuzzle {
  id: string;
  emojis: string;
  tmdbId: number;
  title: string;
  year: number | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}
