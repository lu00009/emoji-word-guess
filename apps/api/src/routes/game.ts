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
  LEADERBOARD_CACHE_KEY,
  type CacheClient
} from "../services/cache.js";
import {
  calculateCorrectScore,
  getRemainingSeconds,
  isQuestionExpired
} from "../services/scoring.js";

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
  return status === "solved" || status === "failed" || status === "timeout";
}

function toPublicQuestion(
  question: StoredGameQuestion,
  total: number,
  now: Date
): PublicGameQuestion {
  const resolved = isResolved(question.status);
  const expiresAt = question.expiresAt ?? now;

  return {
    index: question.orderIndex,
    total,
    emojis: question.emojis,
    attemptsUsed: question.attemptsUsed,
    maxAttempts: GAME_CONSTANTS.MAX_TRIES_PER_QUESTION,
    remainingSeconds: resolved ? 0 : getRemainingSeconds(expiresAt, now),
    durationSeconds: GAME_CONSTANTS.SECONDS_PER_QUESTION,
    expiresAt: expiresAt.toISOString(),
    status: question.status === "pending" ? "active" : question.status,
    scoreAwarded: question.scoreAwarded,
    wrongGuesses: parseWrongGuesses(question.wrongGuessesJson),
    ...(resolved
      ? {
          answer: {
            tmdbId: question.tmdbId,
            title: question.title,
            year: question.year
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
      startedAt: game.startedAt.toISOString(),
      completedAt: game.completedAt ? game.completedAt.toISOString() : null
    },
    currentQuestion: currentQuestionRow
      ? toPublicQuestion(currentQuestionRow, total, now)
      : null,
    questions: questions.map((q) => {
      const resolved = isResolved(q.status);
      return {
        index: q.orderIndex,
        emojis: q.emojis,
        status: q.status === "pending" ? "active" : q.status,
        attemptsUsed: q.attemptsUsed,
        scoreAwarded: q.scoreAwarded,
        ...(resolved
          ? {
              answer: {
                tmdbId: q.tmdbId,
                title: q.title,
                year: q.year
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
  data: GameWithQuestions,
  now: Date
): Promise<{ data: GameWithQuestions; timedOut: boolean; timedOutQuestion?: StoredGameQuestion }> {
  if (data.game.status === "completed") {
    return { data, timedOut: false };
  }

  const current = data.questions[data.game.currentIndex];
  if (
    !current ||
    current.status !== "active" ||
    !current.expiresAt ||
    !isQuestionExpired(current.expiresAt, now)
  ) {
    return { data, timedOut: false };
  }

  const updatedQuestion = await store.updateGameQuestion(current.id, {
    status: "timeout",
    answeredAt: now,
    scoreAwarded: 0
  });

  data.questions[data.game.currentIndex] = updatedQuestion;

  if (data.game.currentIndex === data.questions.length - 1) {
    data.game = await store.updateGame(data.game.id, {
      status: "completed",
      completedAt: now
    });
    await cache.del(LEADERBOARD_CACHE_KEY);
  }

  return { data, timedOut: true, timedOutQuestion: updatedQuestion };
}

export function createGameRouter(params: {
  getStore: () => AppStore;
  cache: CacheClient;
  now?: () => Date;
}): Router {
  const router = Router();
  const { getStore, cache } = params;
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
    const activePuzzles = await store.listActivePuzzles();

    if (activePuzzles.length < GAME_CONSTANTS.QUESTIONS_PER_GAME) {
      res.status(409).json({
        error: `At least ${GAME_CONSTANTS.QUESTIONS_PER_GAME} active puzzles are required to start a game`
      });
      return;
    }

    const selected = shuffleArray(activePuzzles).slice(0, GAME_CONSTANTS.QUESTIONS_PER_GAME);
    const now = getNow();
    const expiresAt = new Date(
      now.getTime() + GAME_CONSTANTS.SECONDS_PER_QUESTION * 1000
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
    const { data } = await finalizeTimeoutIfExpired(store, cache, existing, now);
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
    const timeoutCheck = await finalizeTimeoutIfExpired(store, cache, existing, now);
    if (timeoutCheck.timedOut && timeoutCheck.timedOutQuestion) {
      const q = timeoutCheck.timedOutQuestion;
      const result: GuessResultResponse = {
        correct: false,
        questionStatus: "timeout",
        attemptsUsed: q.attemptsUsed,
        attemptsRemaining: 0,
        remainingSeconds: 0,
        scoreAwarded: 0,
        totalScore: timeoutCheck.data.game.totalScore,
        answer: { tmdbId: q.tmdbId, title: q.title, year: q.year },
        gameCompleted: timeoutCheck.data.game.status === "completed"
      };
      res.json(result);
      return;
    }

    const current = existing.questions[existing.game.currentIndex];
    if (!current || current.status !== "active" || !current.expiresAt) {
      res.status(409).json({ error: "This puzzle is already closed. Move to the next puzzle." });
      return;
    }

    const wrongGuesses = parseWrongGuesses(current.wrongGuessesJson);
    if (wrongGuesses.includes(parsedBody.data.tmdbId)) {
      res.status(400).json({ error: "You already guessed that film" });
      return;
    }

    const isLastQuestion = existing.game.currentIndex === existing.questions.length - 1;
    const isCorrect = parsedBody.data.tmdbId === current.tmdbId;
    const nextAttempts = current.attemptsUsed + 1;
    const remainingSeconds = getRemainingSeconds(current.expiresAt, now);

    if (isCorrect) {
      const scoreAwarded = calculateCorrectScore(remainingSeconds);
      await store.updateGameQuestion(current.id, {
        attemptsUsed: nextAttempts,
        status: "solved",
        answeredAt: now,
        scoreAwarded
      });

      const nextTotalScore = existing.game.totalScore + scoreAwarded;
      const updatedGame = await store.updateGame(existing.game.id, {
        totalScore: nextTotalScore,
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
        remainingSeconds,
        scoreAwarded,
        totalScore: updatedGame.totalScore,
        answer: { tmdbId: current.tmdbId, title: current.title, year: current.year },
        gameCompleted: updatedGame.status === "completed"
      };
      res.json(result);
      return;
    }

    const updatedWrong = [...wrongGuesses, parsedBody.data.tmdbId];
    const outOfTries = nextAttempts >= GAME_CONSTANTS.MAX_TRIES_PER_QUESTION;

    await store.updateGameQuestion(current.id, {
      attemptsUsed: nextAttempts,
      wrongGuessesJson: JSON.stringify(updatedWrong),
      ...(outOfTries ? { status: "failed", answeredAt: now, scoreAwarded: 0 } : {})
    });

    let updatedGame = existing.game;
    if (outOfTries && isLastQuestion) {
      updatedGame = await store.updateGame(existing.game.id, {
        status: "completed",
        completedAt: now
      });
      await cache.del(LEADERBOARD_CACHE_KEY);
    }

    const result: GuessResultResponse = {
      correct: false,
      questionStatus: outOfTries ? "failed" : "active",
      attemptsUsed: nextAttempts,
      attemptsRemaining: Math.max(0, GAME_CONSTANTS.MAX_TRIES_PER_QUESTION - nextAttempts),
      remainingSeconds: outOfTries ? 0 : remainingSeconds,
      scoreAwarded: 0,
      totalScore: updatedGame.totalScore,
      ...(outOfTries
        ? { answer: { tmdbId: current.tmdbId, title: current.title, year: current.year } }
        : {}),
      gameCompleted: updatedGame.status === "completed"
    };
    res.json(result);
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
    const timeoutCheck = await finalizeTimeoutIfExpired(store, cache, existing, now);
    const data = timeoutCheck.data;

    const current = data.questions[data.game.currentIndex];
    if (!current || !isResolved(current.status)) {
      res.status(409).json({ error: "Finish the current puzzle before advancing" });
      return;
    }

    const nextIndex = data.game.currentIndex + 1;
    if (nextIndex >= data.questions.length) {
      data.game = await store.updateGame(data.game.id, {
        status: "completed",
        completedAt: now
      });
      await cache.del(LEADERBOARD_CACHE_KEY);
      res.json(serializeGameState(data, now));
      return;
    }

    const nextQuestion = data.questions[nextIndex]!;
    if (nextQuestion.status !== "pending") {
      res.json(serializeGameState(data, now));
      return;
    }

    const expiresAt = new Date(
      now.getTime() + GAME_CONSTANTS.SECONDS_PER_QUESTION * 1000
    );

    const updatedNext = await store.updateGameQuestion(nextQuestion.id, {
      status: "active",
      startedAt: now,
      expiresAt
    });
    const updatedGame = await store.updateGame(data.game.id, {
      currentIndex: nextIndex
    });

    data.questions[nextIndex] = updatedNext;
    data.game = updatedGame;

    res.json(serializeGameState(data, now));
    })
  );

  return router;
}
