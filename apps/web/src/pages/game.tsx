import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type {
  GameStateResponse,
  GuessResultResponse,
  MovieOption
} from "@emoji-movie-quiz/shared";
import { MovieAutocomplete } from "../components/MovieAutocomplete.js";
import { apiRequest } from "../lib/api.js";

export function GamePage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<GameStateResponse | null>(null);
  const [selectedMovie, setSelectedMovie] = useState<MovieOption | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadGame = useCallback(async () => {
    if (!gameId) return;
    try {
      const data = await apiRequest<GameStateResponse>(`/api/games/${gameId}`);
      setState(data);
      if (data.game.status === "completed" && !data.currentQuestion) {
        navigate(`/results/${gameId}`, { replace: true });
      }
      if (data.currentQuestion) {
        setSecondsLeft(data.currentQuestion.remainingSeconds);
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

  // Local countdown synced to server expiresAt; server still owns the real timer.
  useEffect(() => {
    if (!currentQuestion || !isActive) return;

    const expiresMs = new Date(currentQuestion.expiresAt).getTime();
    const tick = () => {
      const next = Math.max(0, Math.ceil((expiresMs - Date.now()) / 1000));
      setSecondsLeft(next);
      if (next === 0) {
        void loadGame();
      }
    };

    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [currentQuestion, isActive, loadGame]);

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
        setFeedback(
          `Correct! +${result.scoreAwarded} pts (${result.remainingSeconds}s left)`
        );
      } else if (result.questionStatus === "timeout") {
        setFeedback("Time ran out! 0 pts.");
      } else if (result.questionStatus === "failed") {
        setFeedback("Out of tries! 0 pts.");
      } else {
        setFeedback(
          `Not "${selectedMovie.title}". ${result.attemptsRemaining} ${
            result.attemptsRemaining === 1 ? "try" : "tries"
          } left.`
        );
      }

      const refreshed = await apiRequest<GameStateResponse>(`/api/games/${gameId}`);
      setState(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit guess");
    } finally {
      setSubmitting(false);
    }
  };

  const handleNext = async () => {
    if (!gameId || !state) return;

    if (state.game.status === "completed") {
      navigate(`/results/${gameId}`);
      return;
    }

    setSubmitting(true);
    setError(null);
    setFeedback(null);
    setSelectedMovie(null);

    try {
      const nextState = await apiRequest<GameStateResponse>(
        `/api/games/${gameId}/next`,
        { method: "POST" }
      );
      setState(nextState);
      if (nextState.game.status === "completed") {
        navigate(`/results/${gameId}`);
      } else if (nextState.currentQuestion) {
        setSecondsLeft(nextState.currentQuestion.remainingSeconds);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not advance");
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
    Math.min(100, (secondsLeft / currentQuestion.durationSeconds) * 100)
  );
  const timerClass =
    secondsLeft <= 7 ? "low" : secondsLeft <= 15 ? "mid" : "";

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
              Time left: <strong>{isActive ? `${secondsLeft}s` : "—"}</strong>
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
              style={{ width: `${isActive ? timerPercent : 0}%` }}
            />
          </div>
        </div>

        <div className="emoji-stage" aria-label="Emoji movie clue">
          {currentQuestion.emojis}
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

            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={!selectedMovie || submitting}
              onClick={handleSubmitGuess}
            >
              {submitting
                ? "Checking…"
                : selectedMovie
                  ? `Guess: ${selectedMovie.title}${
                      selectedMovie.year ? ` (${selectedMovie.year})` : ""
                    }`
                  : "Pick a film to guess"}
            </button>
          </div>
        ) : (
          <div className="stack">
            <div className="card" style={{ background: "#121428" }}>
              <div className="stat-label">The film was</div>
              <div style={{ fontSize: "1.35rem", fontWeight: 800, marginTop: "0.2rem" }}>
                {currentQuestion.answer?.title}
                {currentQuestion.answer?.year
                  ? ` (${currentQuestion.answer.year})`
                  : ""}
              </div>
              <div className="muted" style={{ marginTop: "0.25rem" }}>
                {currentQuestion.status === "solved"
                  ? `Solved! +${currentQuestion.scoreAwarded} pts`
                  : currentQuestion.status === "timeout"
                    ? "Timed out — 0 pts"
                    : "Out of tries — 0 pts"}
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={submitting}
              onClick={handleNext}
            >
              {state.game.status === "completed" ||
              currentQuestion.index === currentQuestion.total - 1
                ? "See Final Results"
                : "Next Puzzle →"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
