import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import {
  gameQuestions,
  games,
  puzzles,
  refreshTokens,
  users,
  type Database
} from "@emoji-movie-quiz/db";
import {
  GAME_CONSTANTS,
  type AdminPuzzle,
  type AuthUser,
  type LeaderboardEntry,
  type PuzzleAdminCreate,
  type PuzzleAdminUpdate,
  type QuestionStatus,
  type UserRole
} from "@emoji-movie-quiz/shared";

export interface StoredRefreshToken {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedById: string | null;
}

export interface StoredGame {
  id: string;
  userId: string;
  status: "in_progress" | "completed";
  totalScore: number;
  currentIndex: number;
  remainingMs: number;
  timerStartedAt: Date | null;
  startedAt: Date;
  completedAt: Date | null;
}

export interface StoredGameQuestion {
  id: string;
  gameId: string;
  puzzleId: string | null;
  orderIndex: number;
  emojis: string;
  tmdbId: number;
  title: string;
  year: number | null;
  posterPath: string | null;
  hint: string | null;
  genre: string | null;
  attemptsUsed: number;
  status: "pending" | QuestionStatus;
  startedAt: Date | null;
  expiresAt: Date | null;
  answeredAt: Date | null;
  scoreAwarded: number;
  wrongGuessesJson: string;
}

export interface GameWithQuestions {
  game: StoredGame;
  questions: StoredGameQuestion[];
}

export interface AppStore {
  checkHealth(): Promise<void>;
  upsertUserFromGoogle(input: {
    googleSub: string;
    email: string;
    name: string;
    pictureUrl: string | null;
    role: UserRole;
  }): Promise<AuthUser>;
  getUserById(id: string): Promise<AuthUser | null>;

  createRefreshToken(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<StoredRefreshToken>;
  findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null>;
  consumeRefreshToken(tokenId: string, replacedById: string): Promise<boolean>;
  revokeRefreshTokenFamily(familyId: string): Promise<void>;

  listActivePuzzles(): Promise<AdminPuzzle[]>;
  listAllPuzzles(): Promise<AdminPuzzle[]>;
  createPuzzle(input: PuzzleAdminCreate, createdBy: string): Promise<AdminPuzzle>;
  createPuzzlesBulk(inputs: PuzzleAdminCreate[], createdBy: string): Promise<AdminPuzzle[]>;
  updatePuzzle(id: string, input: PuzzleAdminUpdate): Promise<AdminPuzzle | null>;
  deletePuzzle(id: string): Promise<boolean>;

  createGame(
    userId: string,
    selectedPuzzles: AdminPuzzle[],
    firstStartedAt: Date,
    firstExpiresAt: Date
  ): Promise<GameWithQuestions>;
  getGameWithQuestions(gameId: string): Promise<GameWithQuestions | null>;
  listRecentGamesByUser(userId: string, limit: number): Promise<StoredGame[]>;
  updateGameQuestion(
    questionId: string,
    patch: Partial<{
      posterPath: string | null;
      attemptsUsed: number;
      status: StoredGameQuestion["status"];
      startedAt: Date | null;
      expiresAt: Date | null;
      answeredAt: Date | null;
      scoreAwarded: number;
      wrongGuessesJson: string;
    }>
  ): Promise<StoredGameQuestion>;
  updateGame(
    gameId: string,
    patch: Partial<{
      status: StoredGame["status"];
      totalScore: number;
      currentIndex: number;
      remainingMs: number;
      timerStartedAt: Date | null;
      completedAt: Date | null;
    }>
  ): Promise<StoredGame>;

  getLeaderboard(limit: number): Promise<LeaderboardEntry[]>;
}

function mapAdminPuzzle(row: typeof puzzles.$inferSelect): AdminPuzzle {
  return {
    id: row.id,
    emojis: row.emojis,
    tmdbId: row.tmdbId,
    title: row.title,
    year: row.year ?? null,
    posterPath: row.posterPath ?? null,
    hint: row.hint ?? null,
    genre: row.genre ?? null,
    active: row.active,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString()
  };
}

function mapUser(row: typeof users.$inferSelect): AuthUser {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    pictureUrl: row.pictureUrl ?? null,
    role: row.role
  };
}

export class DrizzleAppStore implements AppStore {
  constructor(private readonly db: Database) {}

  async checkHealth(): Promise<void> {
    await this.db.execute(sql`SELECT 1`);
  }

  async upsertUserFromGoogle(input: {
    googleSub: string;
    email: string;
    name: string;
    pictureUrl: string | null;
    role: UserRole;
  }): Promise<AuthUser> {
    const [row] = await this.db
      .insert(users)
      .values({
        googleSub: input.googleSub,
        email: input.email,
        name: input.name,
        pictureUrl: input.pictureUrl,
        role: input.role,
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: users.googleSub,
        set: {
          email: input.email,
          name: input.name,
          pictureUrl: input.pictureUrl,
          role: input.role,
          updatedAt: new Date()
        }
      })
      .returning();

    if (!row) {
      throw new Error("Failed to upsert user");
    }
    return mapUser(row);
  }

  async getUserById(id: string): Promise<AuthUser | null> {
    const [row] = await this.db.select().from(users).where(eq(users.id, id)).limit(1);
    return row ? mapUser(row) : null;
  }

  async createRefreshToken(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<StoredRefreshToken> {
    const [row] = await this.db
      .insert(refreshTokens)
      .values({
        userId: input.userId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt
      })
      .returning();

    if (!row) {
      throw new Error("Failed to create refresh token");
    }
    return row;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    const [row] = await this.db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  }

  async consumeRefreshToken(tokenId: string, replacedById: string): Promise<boolean> {
    const updated = await this.db
      .update(refreshTokens)
      .set({
        revokedAt: new Date(),
        replacedById
      })
      .where(and(eq(refreshTokens.id, tokenId), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });

    return updated.length === 1;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  }

  async listActivePuzzles(): Promise<AdminPuzzle[]> {
    const rows = await this.db
      .select()
      .from(puzzles)
      .where(eq(puzzles.active, true));
    return rows.map(mapAdminPuzzle);
  }

  async listAllPuzzles(): Promise<AdminPuzzle[]> {
    const rows = await this.db
      .select()
      .from(puzzles)
      .orderBy(desc(puzzles.createdAt));
    return rows.map(mapAdminPuzzle);
  }

  async createPuzzle(input: PuzzleAdminCreate, createdBy: string): Promise<AdminPuzzle> {
    const [row] = await this.db
      .insert(puzzles)
      .values({
        emojis: input.emojis,
        tmdbId: input.tmdbId,
        title: input.title,
        year: input.year ?? null,
        posterPath: input.posterPath || null,
        hint: input.hint || null,
        genre: input.genre || null,
        active: input.active ?? true,
        createdBy,
        updatedAt: new Date()
      })
      .returning();

    if (!row) {
      throw new Error("Failed to create puzzle");
    }
    return mapAdminPuzzle(row);
  }

  async createPuzzlesBulk(inputs: PuzzleAdminCreate[], createdBy: string): Promise<AdminPuzzle[]> {
    const now = new Date();
    const rows = await this.db
      .insert(puzzles)
      .values(
        inputs.map((input) => ({
          emojis: input.emojis,
          tmdbId: input.tmdbId,
          title: input.title,
          year: input.year ?? null,
          posterPath: input.posterPath || null,
          hint: input.hint || null,
          genre: input.genre || null,
          active: input.active ?? true,
          createdBy,
          updatedAt: now
        }))
      )
      .onConflictDoNothing({ target: puzzles.tmdbId })
      .returning();

    return rows.map(mapAdminPuzzle);
  }

  async updatePuzzle(id: string, input: PuzzleAdminUpdate): Promise<AdminPuzzle | null> {
    const [row] = await this.db
      .update(puzzles)
      .set({
        ...(input.emojis !== undefined ? { emojis: input.emojis } : {}),
        ...(input.tmdbId !== undefined ? { tmdbId: input.tmdbId } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.year !== undefined ? { year: input.year } : {}),
        ...(input.posterPath !== undefined ? { posterPath: input.posterPath || null } : {}),
        ...(input.hint !== undefined ? { hint: input.hint || null } : {}),
        ...(input.genre !== undefined ? { genre: input.genre || null } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        updatedAt: new Date()
      })
      .where(eq(puzzles.id, id))
      .returning();

    return row ? mapAdminPuzzle(row) : null;
  }

  async deletePuzzle(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(puzzles)
      .where(eq(puzzles.id, id))
      .returning({ id: puzzles.id });
    return deleted.length > 0;
  }

  async createGame(
    userId: string,
    selectedPuzzles: AdminPuzzle[],
    firstStartedAt: Date,
    firstExpiresAt: Date
  ): Promise<GameWithQuestions> {
    const [game] = await this.db
      .insert(games)
      .values({
        userId,
        status: "in_progress",
        totalScore: 0,
        currentIndex: 0,
        remainingMs: GAME_CONSTANTS.GAME_DURATION_SECONDS * 1000,
        timerStartedAt: firstStartedAt,
        startedAt: firstStartedAt
      })
      .returning();

    if (!game) {
      throw new Error("Failed to create game");
    }

    const questionRows = await this.db
      .insert(gameQuestions)
      .values(
        selectedPuzzles.map((puzzle, index) => ({
          gameId: game.id,
          puzzleId: puzzle.id,
          orderIndex: index,
          emojis: puzzle.emojis,
          tmdbId: puzzle.tmdbId,
          title: puzzle.title,
          year: puzzle.year,
          posterPath: puzzle.posterPath ?? null,
          hint: puzzle.hint ?? null,
          genre: puzzle.genre ?? null,
          attemptsUsed: 0,
          status: index === 0 ? ("active" as const) : ("pending" as const),
          startedAt: index === 0 ? firstStartedAt : null,
          expiresAt: index === 0 ? firstExpiresAt : null,
          scoreAwarded: 0,
          wrongGuessesJson: "[]"
        }))
      )
      .returning();

    questionRows.sort((a, b) => a.orderIndex - b.orderIndex);
    return { game, questions: questionRows };
  }

  async getGameWithQuestions(gameId: string): Promise<GameWithQuestions | null> {
    const [game] = await this.db
      .select()
      .from(games)
      .where(eq(games.id, gameId))
      .limit(1);

    if (!game) {
      return null;
    }

    const questions = await this.db
      .select()
      .from(gameQuestions)
      .where(eq(gameQuestions.gameId, gameId))
      .orderBy(asc(gameQuestions.orderIndex));

    return { game, questions };
  }

  async listRecentGamesByUser(userId: string, limit: number): Promise<StoredGame[]> {
    return this.db
      .select()
      .from(games)
      .where(eq(games.userId, userId))
      .orderBy(desc(games.startedAt))
      .limit(limit);
  }

  async updateGameQuestion(
    questionId: string,
    patch: Partial<{
      posterPath: string | null;
      attemptsUsed: number;
      status: StoredGameQuestion["status"];
      startedAt: Date | null;
      expiresAt: Date | null;
      answeredAt: Date | null;
      scoreAwarded: number;
      wrongGuessesJson: string;
    }>
  ): Promise<StoredGameQuestion> {
    const [updated] = await this.db
      .update(gameQuestions)
      .set(patch)
      .where(eq(gameQuestions.id, questionId))
      .returning();

    if (!updated) {
      throw new Error("Game question not found");
    }
    return updated;
  }

  async updateGame(
    gameId: string,
    patch: Partial<{
      status: StoredGame["status"];
      totalScore: number;
      currentIndex: number;
      remainingMs: number;
      timerStartedAt: Date | null;
      completedAt: Date | null;
    }>
  ): Promise<StoredGame> {
    const [updated] = await this.db
      .update(games)
      .set(patch)
      .where(eq(games.id, gameId))
      .returning();

    if (!updated) {
      throw new Error("Game not found");
    }
    return updated;
  }

  async getLeaderboard(limit: number): Promise<LeaderboardEntry[]> {
    const result = await this.db.execute(sql`
      SELECT
        u.id AS "userId",
        u.name AS "name",
        u.picture_url AS "pictureUrl",
        MAX(g.total_score)::int AS "bestScore",
        COUNT(g.id)::int AS "gamesPlayed"
      FROM games g
      INNER JOIN users u ON u.id = g.user_id
      WHERE g.status = 'completed'
      GROUP BY u.id, u.name, u.picture_url
      ORDER BY "bestScore" DESC, "gamesPlayed" ASC, u.name ASC
      LIMIT ${limit}
    `);

    const rows = result.rows as Array<{
      userId: string;
      name: string;
      pictureUrl: string | null;
      bestScore: number;
      gamesPlayed: number;
    }>;

    return rows.map((row, idx) => ({
      rank: idx + 1,
      userId: row.userId,
      name: row.name,
      pictureUrl: row.pictureUrl ?? null,
      bestScore: Number(row.bestScore),
      gamesPlayed: Number(row.gamesPlayed)
    }));
  }
}
