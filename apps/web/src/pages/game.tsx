import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type {
  GameStateResponse,
  GuessResultResponse,
  MovieOption
} from "@emoji-movie-quiz/shared";
import { MovieAutocomplete } from "../components/MovieAutocomplete.js";
import { apiRequest } from "../lib/api.js";

const TMDB_POSTER_BASE = "https://image.tmdb.org/t/p/w342";
const REVEAL_FLASH_MS = 1800;

export function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<GameStateResponse | null>(null);
  const [selectedMovie, setSelectedMovie] = useState<MovieOption | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(180);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGame = useCallback(async () => {
    if (!gameId) return;
    try {
      const data = await apiRequest<GameStateResponse>(`/api/games/${gameId}`);
      setState(data);
      setSecondsLeft(data.game.remainingSeconds);
      if (data.game.status === "completed" && !data.currentQuestion) {
        navigate(`/results/${gameId}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load game");
    } finally {
      setLoading(false);
    }
  }, [gameId, navigate]);

  useEffect(() => {
    void loadGame();
  }, [loadGame]);

  const currentQuestion = state?.currentQuestion ?? null;
  const isActive = currentQuestion?.status === "active";
  const timerRunning = Boolean(state?.game.timerRunning);
  const gameExpiresAt = state?.game.expiresAt ?? null;

  // Shared 180s active-play clock synced to server expiresAt; pauses during reveal flash.
  useEffect(() => {
    if (!state) return;
    if (!timerRunning || !gameExpiresAt) {
      setSecondsLeft(state.game.remainingSeconds);
      return;
    }

    const expiresMs = new Date(gameExpiresAt).getTime();
    let expiredRequested = false;
    const id = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      setSecondsLeft(next);
      if (next === 0 && !expiredRequested) {
        expiredRequested = true;
        window.clearInterval(id);
        void loadGame();
      }
    }, 250);

    setSecondsLeft(Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000)));
    return () => window.clearInterval(id);
  }, [state, timerRunning, gameExpiresAt, loadGame]);

  // Auto-advance after brief reveal flash (~1.8s) with no Next button.
  useEffect(() => {
    if (!gameId || !state || !currentQuestion || isActive) {
      return;
    }

    const isFinished =
      state.game.status === "completed" ||
      currentQuestion.index >= currentQuestion.total - 1;

    const timer = window.setTimeout(async () => {
      if (isFinished) {
        navigate(`/results/${gameId}`, { replace: true });
        return;
      }

      setError(null);
      setFeedback(null);
      setSelectedMovie(null);
      try {
        const nextState = await apiRequest<GameStateResponse>(
          `/api/games/${gameId}/next`,
          { method: "POST" }
        );
        setState(nextState);
        setSecondsLeft(nextState.game.remainingSeconds);
        if (nextState.game.status === "completed") {
          navigate(`/results/${gameId}`, { replace: true });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not advance to next puzzle");
      }
    }, REVEAL_FLASH_MS);

    return () => window.clearTimeout(timer);
  }, [gameId, state, currentQuestion, isActive, navigate]);

  const handleSubmitGuess = async () => {
    if (!gameId || !selectedMovie || !isActive) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);

    try {
      const result = await apiRequest<GuessResultResponse>(
        `/api/games/${gameId}/guess`,
        {
          method: "POST",
          body: JSON.stringify({ tmdbId: selectedMovie.tmdbId })
        }
      );

      setSelectedMovie(null);

      if (result.correct) {
        setFeedback(`Correct! +${result.scoreAwarded} pts`);
      } else if (result.questionStatus === "timeout") {
        setFeedback("Time ran out! Game complete.");
      } else if (result.questionStatus === "failed") {
        setFeedback("Out of tries! 0 pts.");
      } else {
        setFeedback(
          `Not "${selectedMovie.title}". ${result.attemptsRemaining} ${
            result.attemptsRemaining === 1 ? "try" : "tries"
          } left.`
        );
      }

      if (
        result.gameCompleted &&
        result.answer &&
        (result.questionStatus === "solved" || result.questionStatus === "failed") &&
        state &&
        currentQuestion
      ) {
        // Keep the last puzzle's ~1.8s poster reveal flash before auto-navigating to Results.
        setSecondsLeft(result.gameRemainingSeconds);
        setState({
          ...state,
          game: {
            ...state.game,
            status: "completed",
            score: result.totalScore,
            remainingSeconds: result.gameRemainingSeconds,
            timerRunning: false,
            expiresAt: null
          },
          currentQuestion: {
            ...currentQuestion,
            attemptsUsed: result.attemptsUsed,
            status: result.questionStatus,
            scoreAwarded: result.scoreAwarded,
            remainingSeconds: 0,
            answer: result.answer
          }
        });
        return;
      }

      const refreshed = await apiRequest<GameStateResponse>(`/api/games/${gameId}`);
      setState(refreshed);
      setSecondsLeft(refreshed.game.remainingSeconds);
      if (refreshed.game.status === "completed" && !refreshed.currentQuestion) {
        navigate(`/results/${gameId}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit guess");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSkip = async () => {
    if (!gameId || !isActive || submitting) return;
    setSubmitting(true);
    setError(null);
    setFeedback(null);
    setSelectedMovie(null);

    try {
      const nextState = await apiRequest<GameStateResponse>(
        `/api/games/${gameId}/skip`,
        { method: "POST" }
      );
      setState(nextState);
      setSecondsLeft(nextState.game.remainingSeconds);
      if (nextState.game.status === "completed") {
        navigate(`/results/${gameId}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not skip puzzle");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return <div className="card">Loading puzzle…</div>;
  }

  if (error && !state) {
    return <div className="alert alert-error">{error}</div>;
  }

  if (!state || !currentQuestion) {
    return (
      <div className="card stack">
        <h1 className="title">Game complete</h1>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => navigate(`/results/${gameId}`)}
        >
          View Results
        </button>
      </div>
    );
  }

  const timerPercent = Math.max(
    0,
    Math.min(100, (secondsLeft / state.game.durationSeconds) * 100)
  );
  const timerClass =
    secondsLeft <= 30 ? "low" : secondsLeft <= 75 ? "mid" : "";

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row-between">
          <span className="badge">
            Puzzle {currentQuestion.index + 1} / {currentQuestion.total}
          </span>
          <span className="badge">Score: {state.game.score} pts</span>
        </div>

        <div className="stack" style={{ gap: "0.4rem" }}>
          <div className="row-between">
            <span className="muted" style={{ fontSize: "0.85rem" }}>
              Game time left:{" "}
              <strong>
                {secondsLeft}s{!timerRunning && !isActive ? " (paused)" : ""}
              </strong>
            </span>
            <span className="tries-dots" aria-label="Tries remaining">
              {Array.from({ length: currentQuestion.maxAttempts }).map((_, i) => (
                <span
                  key={i}
                  className={`try-dot${
                    i < currentQuestion.attemptsUsed ? " used" : ""
                  }`}
                />
              ))}
            </span>
          </div>
          <div className="timer-track">
            <div
              className={`timer-fill ${timerClass}`}
              style={{ width: `${timerPercent}%` }}
            />
          </div>
        </div>

        <div className="emoji-stage" aria-label="Emoji movie clue">
          <div>{currentQuestion.emojis}</div>
          {(currentQuestion.genre || currentQuestion.hint) && (
            <div className="row" style={{ justifyContent: "center", gap: "0.5rem" }}>
              {currentQuestion.genre && (
                <span className="genre-pill">{currentQuestion.genre}</span>
              )}
              {currentQuestion.hint && (
                <span className="hint-pill">Hint: {currentQuestion.hint}</span>
              )}
            </div>
          )}
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {feedback && (
          <div
            className={`alert ${
              currentQuestion.status === "solved" ? "alert-success" : "alert-error"
            }`}
          >
            {feedback}
          </div>
        )}

        {isActive ? (
          <div className="stack">
            <MovieAutocomplete
              onSelect={setSelectedMovie}
              disabled={submitting}
              disabledIds={currentQuestion.wrongGuesses}
              resetKey={`${currentQuestion.index}-${currentQuestion.attemptsUsed}`}
              placeholder="Type a film title and pick from autocomplete…"
            />

            <div className="game-actions">
              <button
                type="button"
                className="btn btn-primary game-guess-btn"
                disabled={!selectedMovie || submitting}
                onClick={handleSubmitGuess}
              >
                <span className="game-guess-label">
                  {submitting
                    ? "Checking…"
                    : selectedMovie
                      ? `Guess: ${selectedMovie.title}${
                          selectedMovie.year ? ` (${selectedMovie.year})` : ""
                        }`
                      : "Pick a film to guess"}
                </span>
              </button>
              <button
                type="button"
                className="btn btn-secondary game-skip-btn"
                disabled={submitting}
                onClick={handleSkip}
              >
                Skip →
              </button>
            </div>
          </div>
        ) : (
          <div className="card reveal-card">
            {currentQuestion.answer?.posterPath ? (
              <img
                src={`${TMDB_POSTER_BASE}${currentQuestion.answer.posterPath}`}
                alt={currentQuestion.answer.title}
                className="poster-reveal"
              />
            ) : (
              <div className="poster-reveal poster-placeholder" aria-hidden="true">
                🎬
              </div>
            )}
            <div className="stack" style={{ gap: "0.35rem", flex: 1 }}>
              <div className="stat-label">The film was</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800 }}>
                {currentQuestion.answer?.title}
                {currentQuestion.answer?.year
                  ? ` (${currentQuestion.answer.year})`
                  : ""}
              </div>
              <div className="muted">
                {currentQuestion.status === "solved"
                  ? `Solved! +${currentQuestion.scoreAwarded} pts`
                  : currentQuestion.status === "timeout"
                    ? "Time ran out — 0 pts"
                    : "Out of tries — 0 pts"}
              </div>
              <div className="muted" style={{ fontSize: "0.82rem" }}>
                {state.game.status === "completed" ||
                currentQuestion.index >= currentQuestion.total - 1
                  ? "Loading final results…"
                  : "Loading next puzzle…"}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
