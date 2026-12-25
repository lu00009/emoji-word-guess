import {
  boolean,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["user", "admin"]);
export const gameStatusEnum = pgEnum("game_status", ["in_progress", "completed"]);
export const questionStatusEnum = pgEnum("question_status", [
  "pending",
  "active",
  "solved",
  "failed",
  "timeout",
  "skipped"
]);

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  googleSub: text("google_sub").notNull().unique(),
  email: text("email").notNull().unique(),
  name: text("name").notNull(),
  pictureUrl: text("picture_url"),
  role: userRoleEnum("role").notNull().default("user"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

export const refreshTokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    replacedById: uuid("replaced_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
  },
  (table) => [
    index("refresh_tokens_family_idx").on(table.familyId),
    index("refresh_tokens_user_idx").on(table.userId)
  ]
);

export const puzzles = pgTable("puzzles", {
  id: uuid("id").defaultRandom().primaryKey(),
  emojis: text("emojis").notNull(),
  tmdbId: integer("tmdb_id").notNull().unique(),
  title: text("title").notNull(),
  year: integer("year"),
  posterPath: text("poster_path"),
  hint: text("hint"),
  genre: text("genre"),
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

export const games = pgTable(
  "games",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: gameStatusEnum("status").notNull().default("in_progress"),
    totalScore: integer("total_score").notNull().default(0),
    currentIndex: integer("current_index").notNull().default(0),
    remainingMs: integer("remaining_ms").notNull().default(180_000),
    timerStartedAt: timestamp("timer_started_at", { withTimezone: true }),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
  },
  (table) => [
    index("games_user_idx").on(table.userId),
    index("games_status_score_idx").on(table.status, table.totalScore)
  ]
);

export const gameQuestions = pgTable(
  "game_questions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    gameId: uuid("game_id")
      .notNull()
      .references(() => games.id, { onDelete: "cascade" }),
    puzzleId: uuid("puzzle_id").references(() => puzzles.id, { onDelete: "set null" }),
    orderIndex: integer("order_index").notNull(),
    emojis: text("emojis").notNull(),
    tmdbId: integer("tmdb_id").notNull(),
    title: text("title").notNull(),
    year: integer("year"),
    posterPath: text("poster_path"),
    hint: text("hint"),
    genre: text("genre"),
    attemptsUsed: integer("attempts_used").notNull().default(0),
    status: questionStatusEnum("status").notNull().default("pending"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    scoreAwarded: integer("score_awarded").notNull().default(0),
    wrongGuessesJson: text("wrong_guesses_json").notNull().default("[]")
  },
  (table) => [
    uniqueIndex("game_questions_game_order_uq").on(table.gameId, table.orderIndex),
    uniqueIndex("game_questions_game_tmdb_uq").on(table.gameId, table.tmdbId)
  ]
);
