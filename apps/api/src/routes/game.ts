import { Router } from "express";
import {
  GAME_CONSTANTS,
  GuessRequestSchema,
  UuidParamSchema,
  type GameStateResponse,
  type GuessResultResponse,
  type PublicGameQuestion,
  type QuestionStatus
} from "@emoji-movie-quiz/shared";
import { asyncHandler } from "../middleware/async.js";
import type { AppStore, GameWithQuestions, StoredGameQuestion } from "../store.js";
import {
  ACTIVE_PUZZLES_CACHE_KEY,
  LEADERBOARD_CACHE_KEY,
  type CacheClient
} from "../services/cache.js";
import type { AdminPuzzle } from "@emoji-movie-quiz/shared";
import {
  calculateCorrectScore,
  getGameRemainingMs,
  getQuestionSpeedRemainingSeconds,
  normalizeMovieTitle
} from "../services/scoring.js";
import type { TmdbService } from "../services/tmdb.js";

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy;
}

function parseWrongGuesses(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((v): v is number => typeof v === "number")
      : [];
  } catch {
    return [];
  }
}

function isResolved(status: StoredGameQuestion["status"]): status is Exclude<QuestionStatus, "active"> {
  return (
    status === "solved" ||
    status === "failed" ||
    status === "timeout" ||
    status === "skipped"
  );
}

async function ensurePosterPath(
  store: AppStore,
  tmdb: TmdbService | undefined,
  question: StoredGameQuestion
): Promise<string | null> {
  if (question.posterPath) {
    return question.posterPath;
  }
  if (!tmdb?.getMoviePoster) {
    return null;
  }
  const fetched = await tmdb.getMoviePoster(question.tmdbId);
  if (fetched) {
    await store.updateGameQuestion(question.id, { posterPath: fetched });
    question.posterPath = fetched;
  }
  return fetched;
}

function toPublicQuestion(
  question: StoredGameQuestion,
  total: number,
  gameRemainingSeconds: number,
  gameExpiresAtIso: string | null
): PublicGameQuestion {
  const resolved = isResolved(question.status);

  return {
    index: question.orderIndex,
    total,
    emojis: question.emojis,
    hint: question.hint ?? null,
    genre: question.genre ?? null,
    attemptsUsed: question.attemptsUsed,
    maxAttempts: GAME_CONSTANTS.MAX_TRIES_PER_QUESTION,
    remainingSeconds: resolved ? 0 : gameRemainingSeconds,
    durationSeconds: GAME_CONSTANTS.GAME_DURATION_SECONDS,
    expiresAt: gameExpiresAtIso ?? new Date(0).toISOString(),
    status: question.status === "pending" ? "active" : question.status,
    scoreAwarded: question.scoreAwarded,
    wrongGuesses: parseWrongGuesses(question.wrongGuessesJson),
    ...(resolved
      ? {
          answer: {
            tmdbId: question.tmdbId,
            title: question.title,
            year: question.year,
            posterPath: question.posterPath ?? null
          }
        }
      : {})
  };
}

function serializeGameState(data: GameWithQuestions, now: Date): GameStateResponse {
  const { game, questions } = data;
  const total = questions.length;
  const resolvedQuestions = questions.filter((q) => isResolved(q.status));
  const correctCount = questions.filter((q) => q.status === "solved").length;
  const remainingMs = getGameRemainingMs(game, now);
  const remainingSeconds = game.status === "completed" ? 0 : Math.ceil(remainingMs / 1000);
  const timerRunning = game.status === "in_progress" && game.timerStartedAt !== null;
  const expiresAtIso =
    timerRunning && game.timerStartedAt
      ? new Date(game.timerStartedAt.getTime() + game.remainingMs).toISOString()
      : null;

  const currentQuestionRow =
    game.status === "completed"
      ? null
      : questions[game.currentIndex] ?? null;

  return {
    game: {
      id: game.id,
      status: game.status,
      score: game.totalScore,
      totalQuestions: total,
      answeredCount: resolvedQuestions.length,
      correctCount,
      remainingSeconds,
      durationSeconds: GAME_CONSTANTS.GAME_DURATION_SECONDS,
      timerRunning,
      expiresAt: expiresAtIso,
      startedAt: game.startedAt.toISOString(),
      completedAt: game.completedAt ? game.completedAt.toISOString() : null
    },
    currentQuestion: currentQuestionRow
      ? toPublicQuestion(currentQuestionRow, total, remainingSeconds, expiresAtIso)
      : null,
    questions: questions.map((q) => {
      const resolved = isResolved(q.status);
      return {
        index: q.orderIndex,
        emojis: q.emojis,
        hint: q.hint ?? null,
        genre: q.genre ?? null,
        status: q.status === "pending" ? "active" : q.status,
        attemptsUsed: q.attemptsUsed,
        scoreAwarded: q.scoreAwarded,
        ...(resolved
          ? {
              answer: {
                tmdbId: q.tmdbId,
                title: q.title,
                year: q.year,
                posterPath: q.posterPath ?? null
              }
            }
          : {})
      };
    })
  };
}

async function finalizeTimeoutIfExpired(
  store: AppStore,
  cache: CacheClient,
  tmdb: TmdbService | undefined,
  data: GameWithQuestions,
  now: Date
): Promise<{ data: GameWithQuestions; timedOut: boolean; timedOutQuestion?: StoredGameQuestion }> {
  if (data.game.status === "completed") {
    return { data, timedOut: false };
  }

  const remainingMs = getGameRemainingMs(data.game, now);
  if (data.game.timerStartedAt === null || remainingMs > 0) {
    return { data, timedOut: false };
  }

  const unresolved = data.questions
    .map((q, index) => ({ q, index }))
    .filter(({ q }) => !isResolved(q.status));

  await Promise.all(
    unresolved.map(async ({ q, index }) => {
      await ensurePosterPath(store, tmdb, q);
      const updated = await store.updateGameQuestion(q.id, {
        status: "timeout",
        answeredAt: now,
        scoreAwarded: 0
      });
      data.questions[index] = updated;
    })
  );

  const timedOutQuestion = data.questions[data.game.currentIndex];

  data.game = await store.updateGame(data.game.id, {
    status: "completed",
    remainingMs: 0,
    timerStartedAt: null,
    completedAt: now
  });
  await cache.del(LEADERBOARD_CACHE_KEY);

  return { data, timedOut: true, timedOutQuestion };
}

async function advanceToNextPuzzle(params: {
  store: AppStore;
  cache: CacheClient;
  data: GameWithQuestions;
  remainingMs: number;
  now: Date;
}): Promise<GameWithQuestions> {
  const { store, cache, data, remainingMs, now } = params;
  const nextIndex = data.game.currentIndex + 1;

  if (nextIndex >= data.questions.length || remainingMs <= 0) {
    data.game = await store.updateGame(data.game.id, {
      status: "completed",
      remainingMs,
      timerStartedAt: null,
      completedAt: now
    });
    await cache.del(LEADERBOARD_CACHE_KEY);
    return data;
  }

  const nextQuestion = data.questions[nextIndex]!;
  if (nextQuestion.status !== "pending") {
    return data;
  }

  const updatedNext = await store.updateGameQuestion(nextQuestion.id, {
    status: "active",
    startedAt: now
  });
  const updatedGame = await store.updateGame(data.game.id, {
    currentIndex: nextIndex,
    remainingMs,
    timerStartedAt: now
  });

  data.questions[nextIndex] = updatedNext;
  data.game = updatedGame;
  return data;
}

export function createGameRouter(params: {
  getStore: () => AppStore;
  cache: CacheClient;
  tmdb?: TmdbService;
  now?: () => Date;
}): Router {
  const router = Router();
  const { getStore, cache, tmdb } = params;
  const getNow = params.now ?? (() => new Date());

  router.get(
    "/recent",
    asyncHandler(async (req, res) => {
    const store = getStore();
    const games = await store.listRecentGamesByUser(req.user!.id, 5);
    res.json({
      games: games.map((g) => ({
        id: g.id,
        status: g.status,
        score: g.totalScore,
        currentIndex: g.currentIndex,
        startedAt: g.startedAt.toISOString(),
        completedAt: g.completedAt ? g.completedAt.toISOString() : null
      }))
    });
    })
  );

  router.post(
    "/",
    asyncHandler(async (req, res) => {
    const store = getStore();
    let activePuzzles: AdminPuzzle[] | null = null;
    try {
      activePuzzles = await cache.get<AdminPuzzle[]>(ACTIVE_PUZZLES_CACHE_KEY);
    } catch {
      activePuzzles = null;
    }

    if (!activePuzzles) {
      activePuzzles = await store.listActivePuzzles();
      try {
        await cache.set(ACTIVE_PUZZLES_CACHE_KEY, activePuzzles, 300);
      } catch {
        // Non-blocking cache write
      }
    }

    if (activePuzzles.length < GAME_CONSTANTS.QUESTIONS_PER_GAME) {
      res.status(409).json({
        error: `At least ${GAME_CONSTANTS.QUESTIONS_PER_GAME} active puzzles are required to start a game`
      });
      return;
    }

    const selected = shuffleArray(activePuzzles).slice(0, GAME_CONSTANTS.QUESTIONS_PER_GAME);
    const now = getNow();
    const expiresAt = new Date(
      now.getTime() + GAME_CONSTANTS.GAME_DURATION_SECONDS * 1000
    );

    const created = await store.createGame(req.user!.id, selected, now, expiresAt);
    res.status(201).json(serializeGameState(created, now));
    })
  );

  router.get(
    "/:id",
    asyncHandler(async (req, res) => {
    const parsedId = UuidParamSchema.safeParse(req.params);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const store = getStore();
    const existing = await store.getGameWithQuestions(parsedId.data.id);
    if (!existing || existing.game.userId !== req.user!.id) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    const now = getNow();
    const { data } = await finalizeTimeoutIfExpired(store, cache, tmdb, existing, now);
    res.json(serializeGameState(data, now));
    })
  );

  router.post(
    "/:id/guess",
    asyncHandler(async (req, res) => {
    const parsedId = UuidParamSchema.safeParse(req.params);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const parsedBody = GuessRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      res.status(400).json({ error: "Invalid guess payload", details: parsedBody.error.flatten() });
      return;
    }

    const store = getStore();
    const existing = await store.getGameWithQuestions(parsedId.data.id);
    if (!existing || existing.game.userId !== req.user!.id) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    if (existing.game.status === "completed") {
      res.status(409).json({ error: "Game is already completed" });
      return;
    }

    const now = getNow();
    const timeoutCheck = await finalizeTimeoutIfExpired(store, cache, tmdb, existing, now);
    if (timeoutCheck.timedOut && timeoutCheck.timedOutQuestion) {
      const q = timeoutCheck.timedOutQuestion;
      const result: GuessResultResponse = {
        correct: false,
        questionStatus: "timeout",
        attemptsUsed: q.attemptsUsed,
        attemptsRemaining: 0,
        remainingSeconds: 0,
        gameRemainingSeconds: 0,
        gameExpiresAt: null,
        scoreAwarded: 0,
        totalScore: timeoutCheck.data.game.totalScore,
        answer: {
          tmdbId: q.tmdbId,
          title: q.title,
          year: q.year,
          posterPath: q.posterPath ?? null
        },
        gameCompleted: timeoutCheck.data.game.status === "completed"
      };
      res.json(result);
      return;
    }

    const current = existing.questions[existing.game.currentIndex];
    if (!current || current.status !== "active") {
      res.status(409).json({ error: "This puzzle is already closed. Move to the next puzzle." });
      return;
    }

    const wrongGuesses = parseWrongGuesses(current.wrongGuessesJson);
    if (wrongGuesses.includes(parsedBody.data.tmdbId)) {
      res.status(400).json({ error: "You already guessed that film" });
      return;
    }

    const isLastQuestion = existing.game.currentIndex === existing.questions.length - 1;
    let isCorrect = parsedBody.data.tmdbId === current.tmdbId;
    if (!isCorrect && !current.hint && tmdb?.getMovieTitles) {
      const guessedTitles = await tmdb.getMovieTitles(parsedBody.data.tmdbId);
      if (guessedTitles) {
        const expectedTitle = normalizeMovieTitle(current.title);
        const matchesTitle =
          normalizeMovieTitle(guessedTitles.title) === expectedTitle ||
          (guessedTitles.originalTitle !== null &&
            normalizeMovieTitle(guessedTitles.originalTitle) === expectedTitle);
        if (matchesTitle) {
          isCorrect = true;
        }
      }
    }
    const nextAttempts = current.attemptsUsed + 1;
    const nextRemainingMs = getGameRemainingMs(existing.game, now);
    const nextRemainingSeconds = Math.ceil(nextRemainingMs / 1000);
    const speedRemainingSeconds = getQuestionSpeedRemainingSeconds(current.startedAt, now);

    if (isCorrect) {
      const posterPath = await ensurePosterPath(store, tmdb, current);
      const scoreAwarded = calculateCorrectScore(speedRemainingSeconds);
      await store.updateGameQuestion(current.id, {
        attemptsUsed: nextAttempts,
        status: "solved",
        answeredAt: now,
        scoreAwarded
      });

      const nextTotalScore = existing.game.totalScore + scoreAwarded;
      const updatedGame = await store.updateGame(existing.game.id, {
        totalScore: nextTotalScore,
        remainingMs: nextRemainingMs,
        timerStartedAt: null,
        ...(isLastQuestion ? { status: "completed", completedAt: now } : {})
      });

      if (isLastQuestion) {
        await cache.del(LEADERBOARD_CACHE_KEY);
      }

      const result: GuessResultResponse = {
        correct: true,
        questionStatus: "solved",
        attemptsUsed: nextAttempts,
        attemptsRemaining: Math.max(0, GAME_CONSTANTS.MAX_TRIES_PER_QUESTION - nextAttempts),
        remainingSeconds: speedRemainingSeconds,
        gameRemainingSeconds: isLastQuestion ? 0 : nextRemainingSeconds,
        gameExpiresAt: null,
        scoreAwarded,
        totalScore: updatedGame.totalScore,
        answer: {
          tmdbId: current.tmdbId,
          title: current.title,
          year: current.year,
          posterPath
        },
        gameCompleted: updatedGame.status === "completed"
      };
      res.json(result);
      return;
    }

    const updatedWrong = [...wrongGuesses, parsedBody.data.tmdbId];
    const outOfTries = nextAttempts >= GAME_CONSTANTS.MAX_TRIES_PER_QUESTION;
    const posterPath = outOfTries ? await ensurePosterPath(store, tmdb, current) : null;

    await store.updateGameQuestion(current.id, {
      attemptsUsed: nextAttempts,
      wrongGuessesJson: JSON.stringify(updatedWrong),
      ...(outOfTries ? { status: "failed", answeredAt: now, scoreAwarded: 0 } : {})
    });

    let updatedGame = existing.game;
    if (outOfTries) {
      updatedGame = await store.updateGame(existing.game.id, {
        remainingMs: nextRemainingMs,
        timerStartedAt: null,
        ...(isLastQuestion ? { status: "completed", completedAt: now } : {})
      });
      if (isLastQuestion) {
        await cache.del(LEADERBOARD_CACHE_KEY);
      }
    }

    const gameExpiresAt =
      !outOfTries && existing.game.timerStartedAt
        ? new Date(existing.game.timerStartedAt.getTime() + existing.game.remainingMs).toISOString()
        : null;

    const result: GuessResultResponse = {
      correct: false,
      questionStatus: outOfTries ? "failed" : "active",
      attemptsUsed: nextAttempts,
      attemptsRemaining: Math.max(0, GAME_CONSTANTS.MAX_TRIES_PER_QUESTION - nextAttempts),
      remainingSeconds: outOfTries ? 0 : speedRemainingSeconds,
      gameRemainingSeconds: outOfTries && isLastQuestion ? 0 : nextRemainingSeconds,
      gameExpiresAt,
      scoreAwarded: 0,
      totalScore: updatedGame.totalScore,
      ...(outOfTries
        ? {
            answer: {
              tmdbId: current.tmdbId,
              title: current.title,
              year: current.year,
              posterPath
            }
          }
        : {}),
      gameCompleted: updatedGame.status === "completed"
    };
    res.json(result);
    })
  );

  router.post(
    "/:id/skip",
    asyncHandler(async (req, res) => {
    const parsedId = UuidParamSchema.safeParse(req.params);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const store = getStore();
    const existing = await store.getGameWithQuestions(parsedId.data.id);
    if (!existing || existing.game.userId !== req.user!.id) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    if (existing.game.status === "completed") {
      res.json(serializeGameState(existing, getNow()));
      return;
    }

    const now = getNow();
    const timeoutCheck = await finalizeTimeoutIfExpired(store, cache, tmdb, existing, now);
    if (timeoutCheck.timedOut) {
      res.json(serializeGameState(timeoutCheck.data, now));
      return;
    }

    const data = timeoutCheck.data;
    const current = data.questions[data.game.currentIndex];
    if (!current || current.status !== "active") {
      res.status(409).json({ error: "Cannot skip a closed puzzle" });
      return;
    }

    await ensurePosterPath(store, tmdb, current);
    const nextRemainingMs = getGameRemainingMs(data.game, now);

    const skippedQuestion = await store.updateGameQuestion(current.id, {
      status: "skipped",
      answeredAt: now,
      scoreAwarded: 0
    });
    data.questions[data.game.currentIndex] = skippedQuestion;

    const updated = await advanceToNextPuzzle({
      store,
      cache,
      data,
      remainingMs: nextRemainingMs,
      now
    });
    res.json(serializeGameState(updated, now));
    })
  );

  router.post(
    "/:id/next",
    asyncHandler(async (req, res) => {
    const parsedId = UuidParamSchema.safeParse(req.params);
    if (!parsedId.success) {
      res.status(400).json({ error: "Invalid game ID" });
      return;
    }

    const store = getStore();
    const existing = await store.getGameWithQuestions(parsedId.data.id);
    if (!existing || existing.game.userId !== req.user!.id) {
      res.status(404).json({ error: "Game not found" });
      return;
    }

    if (existing.game.status === "completed") {
      res.json(serializeGameState(existing, getNow()));
      return;
    }

    const now = getNow();
    const timeoutCheck = await finalizeTimeoutIfExpired(store, cache, tmdb, existing, now);
    const data = timeoutCheck.data;
    if (timeoutCheck.timedOut) {
      res.json(serializeGameState(data, now));
      return;
    }

    const current = data.questions[data.game.currentIndex];
    if (!current || !isResolved(current.status)) {
      res.status(409).json({ error: "Finish the current puzzle before advancing" });
      return;
    }

    const updated = await advanceToNextPuzzle({
      store,
      cache,
      data,
      remainingMs: getGameRemainingMs(data.game, now),
      now
    });
    res.json(serializeGameState(updated, now));
    })
  );

  return router;
}
