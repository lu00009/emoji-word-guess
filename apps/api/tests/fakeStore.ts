import { randomUUID } from "node:crypto";
import {
  GAME_CONSTANTS,
  type AdminPuzzle,
  type AuthUser,
  type LeaderboardEntry,
  type PuzzleAdminCreate,
  type PuzzleAdminUpdate,
  type UserRole
} from "@emoji-movie-quiz/shared";
import type {
  AppStore,
  GameWithQuestions,
  StoredGame,
  StoredGameQuestion,
  StoredRefreshToken
} from "../src/store.js";

export class FakeAppStore implements AppStore {
  public users = new Map<string, AuthUser & { googleSub: string }>();
  public refreshTokens = new Map<string, StoredRefreshToken>();
  public puzzles = new Map<string, AdminPuzzle>();
  public games = new Map<string, StoredGame>();
  public questions = new Map<string, StoredGameQuestion>();

  async checkHealth(): Promise<void> {
    // In-memory store is always ready
  }

  seedPuzzles(count = 12): void {
    for (let i = 1; i <= count; i += 1) {
      const id = randomUUID();
      const now = new Date().toISOString();
      this.puzzles.set(id, {
        id,
        emojis: `🎬${i}`,
        tmdbId: 1000 + i,
        title: `Secret Film ${i}`,
        year: 2000 + i,
        posterPath: `/poster-${i}.jpg`,
        hint: null,
        genre: "Drama",
        active: true,
        createdAt: now,
        updatedAt: now
      });
    }
  }

  async upsertUserFromGoogle(input: {
    googleSub: string;
    email: string;
    name: string;
    pictureUrl: string | null;
    role: UserRole;
  }): Promise<AuthUser> {
    for (const existing of this.users.values()) {
      if (existing.googleSub === input.googleSub) {
        const updated = { ...existing, ...input };
        this.users.set(existing.id, updated);
        return {
          id: updated.id,
          email: updated.email,
          name: updated.name,
          pictureUrl: updated.pictureUrl,
          role: updated.role
        };
      }
    }

    const id = randomUUID();
    const record = { id, ...input };
    this.users.set(id, record);
    return {
      id,
      email: record.email,
      name: record.name,
      pictureUrl: record.pictureUrl,
      role: record.role
    };
  }

  async getUserById(id: string): Promise<AuthUser | null> {
    const user = this.users.get(id);
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      pictureUrl: user.pictureUrl,
      role: user.role
    };
  }

  async createRefreshToken(input: {
    userId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<StoredRefreshToken> {
    const row: StoredRefreshToken = {
      id: randomUUID(),
      userId: input.userId,
      familyId: input.familyId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      revokedAt: null,
      replacedById: null
    };
    this.refreshTokens.set(row.id, row);
    return row;
  }

  async findRefreshTokenByHash(tokenHash: string): Promise<StoredRefreshToken | null> {
    for (const row of this.refreshTokens.values()) {
      if (row.tokenHash === tokenHash) {
        return { ...row };
      }
    }
    return null;
  }

  async consumeRefreshToken(tokenId: string, replacedById: string): Promise<boolean> {
    const row = this.refreshTokens.get(tokenId);
    if (!row || row.revokedAt !== null) {
      return false;
    }
    row.revokedAt = new Date();
    row.replacedById = replacedById;
    return true;
  }

  async revokeRefreshTokenFamily(familyId: string): Promise<void> {
    const now = new Date();
    for (const row of this.refreshTokens.values()) {
      if (row.familyId === familyId && row.revokedAt === null) {
        row.revokedAt = now;
      }
    }
  }

  async listActivePuzzles(): Promise<AdminPuzzle[]> {
    return [...this.puzzles.values()].filter((p) => p.active);
  }

  async listAllPuzzles(): Promise<AdminPuzzle[]> {
    return [...this.puzzles.values()];
  }

  async createPuzzle(input: PuzzleAdminCreate, _createdBy: string): Promise<AdminPuzzle> {
    for (const existing of this.puzzles.values()) {
      if (existing.tmdbId === input.tmdbId) {
        throw new Error("duplicate key value violates unique constraint");
      }
    }
    const now = new Date().toISOString();
    const puzzle: AdminPuzzle = {
      id: randomUUID(),
      emojis: input.emojis,
      tmdbId: input.tmdbId,
      title: input.title,
      year: input.year ?? null,
      posterPath: input.posterPath || null,
      hint: input.hint || null,
      genre: input.genre || null,
      active: input.active ?? true,
      createdAt: now,
      updatedAt: now
    };
    this.puzzles.set(puzzle.id, puzzle);
    return puzzle;
  }

  async createPuzzlesBulk(inputs: PuzzleAdminCreate[], createdBy: string): Promise<AdminPuzzle[]> {
    const created: AdminPuzzle[] = [];
    for (const input of inputs) {
      const duplicate = [...this.puzzles.values()].some((p) => p.tmdbId === input.tmdbId);
      if (!duplicate) {
        created.push(await this.createPuzzle(input, createdBy));
      }
    }
    return created;
  }

  async updatePuzzle(id: string, input: PuzzleAdminUpdate): Promise<AdminPuzzle | null> {
    const existing = this.puzzles.get(id);
    if (!existing) return null;
    const updated: AdminPuzzle = {
      ...existing,
      ...input,
      posterPath:
        input.posterPath !== undefined ? input.posterPath || null : existing.posterPath,
      hint: input.hint !== undefined ? input.hint || null : existing.hint,
      genre: input.genre !== undefined ? input.genre || null : existing.genre,
      updatedAt: new Date().toISOString()
    };
    this.puzzles.set(id, updated);
    return updated;
  }

  async deletePuzzle(id: string): Promise<boolean> {
    return this.puzzles.delete(id);
  }

  async createGame(
    userId: string,
    selectedPuzzles: AdminPuzzle[],
    firstStartedAt: Date,
    firstExpiresAt: Date
  ): Promise<GameWithQuestions> {
    const game: StoredGame = {
      id: randomUUID(),
      userId,
      status: "in_progress",
      totalScore: 0,
      currentIndex: 0,
      remainingMs: GAME_CONSTANTS.GAME_DURATION_SECONDS * 1000,
      timerStartedAt: firstStartedAt,
      startedAt: firstStartedAt,
      completedAt: null
    };
    this.games.set(game.id, game);

    const questions: StoredGameQuestion[] = selectedPuzzles.map((puzzle, index) => {
      const q: StoredGameQuestion = {
        id: randomUUID(),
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
        status: index === 0 ? "active" : "pending",
        startedAt: index === 0 ? firstStartedAt : null,
        expiresAt: index === 0 ? firstExpiresAt : null,
        answeredAt: null,
        scoreAwarded: 0,
        wrongGuessesJson: "[]"
      };
      this.questions.set(q.id, q);
      return { ...q };
    });

    return { game: { ...game }, questions };
  }

  async getGameWithQuestions(gameId: string): Promise<GameWithQuestions | null> {
    const game = this.games.get(gameId);
    if (!game) return null;
    const questions = [...this.questions.values()]
      .filter((q) => q.gameId === gameId)
      .sort((a, b) => a.orderIndex - b.orderIndex)
      .map((q) => ({ ...q }));
    return { game: { ...game }, questions };
  }

  async listRecentGamesByUser(userId: string, limit: number): Promise<StoredGame[]> {
    return [...this.games.values()]
      .filter((g) => g.userId === userId)
      .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
      .slice(0, limit);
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
    const existing = this.questions.get(questionId);
    if (!existing) throw new Error("Game question not found");
    const updated = { ...existing, ...patch };
    this.questions.set(questionId, updated);
    return { ...updated };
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
    const existing = this.games.get(gameId);
    if (!existing) throw new Error("Game not found");
    const updated = { ...existing, ...patch };
    this.games.set(gameId, updated);
    return { ...updated };
  }

  async getLeaderboard(limit: number): Promise<LeaderboardEntry[]> {
    const byUser = new Map<string, { bestScore: number; gamesPlayed: number }>();
    for (const game of this.games.values()) {
      if (game.status !== "completed") continue;
      const current = byUser.get(game.userId) ?? { bestScore: 0, gamesPlayed: 0 };
      current.bestScore = Math.max(current.bestScore, game.totalScore);
      current.gamesPlayed += 1;
      byUser.set(game.userId, current);
    }

    const entries: LeaderboardEntry[] = [];
    for (const [userId, stats] of byUser.entries()) {
      const user = this.users.get(userId);
      if (!user) continue;
      entries.push({
        rank: 0,
        userId,
        name: user.name,
        pictureUrl: user.pictureUrl,
        bestScore: stats.bestScore,
        gamesPlayed: stats.gamesPlayed
      });
    }

    entries.sort((a, b) => b.bestScore - a.bestScore);
    return entries.slice(0, limit).map((e, i) => ({ ...e, rank: i + 1 }));
  }
}
