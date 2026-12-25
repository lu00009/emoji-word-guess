import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import type { GameStateResponse } from "@emoji-movie-quiz/shared";
import { MoviePosterThumb } from "../components/MoviePosterThumb.js";
import { apiRequest } from "../lib/api.js";

export function ResultsPage() {
  const { gameId } = useParams<{ gameId: string }>();
  const navigate = useNavigate();
  const [state, setState] = useState<GameStateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!gameId) return;
    apiRequest<GameStateResponse>(`/api/games/${gameId}`)
      .then(setState)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load results")
      );
  }, [gameId]);

  const handlePlayAgain = async () => {
    setStarting(true);
    try {
      const next = await apiRequest<GameStateResponse>("/api/games", {
        method: "POST"
      });
      navigate(`/game/${next.game.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start new game");
    } finally {
      setStarting(false);
    }
  };

  if (error && !state) {
    return <div className="alert alert-error">{error}</div>;
  }

  if (!state) {
    return <div className="card">Loading results…</div>;
  }

  const skippedCount = state.questions.filter((q) => q.status === "skipped").length;

  return (
    <div className="stack">
      <div className="card stack">
        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: "2.4rem" }} aria-hidden="true">
            🏆
          </div>
          <h1 className="title">Final Score: {state.game.score} pts</h1>
          <p className="subtitle">
            You solved {state.game.correctCount} out of {state.game.totalQuestions}{" "}
            films{skippedCount > 0 ? ` (${skippedCount} skipped)` : ""}.
          </p>
        </div>

        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            style={{ flex: 1 }}
            disabled={starting}
            onClick={handlePlayAgain}
          >
            {starting ? "Starting…" : "Play Again"}
          </button>
          <Link to="/leaderboard" className="btn btn-secondary" style={{ flex: 1 }}>
            Leaderboard
          </Link>
        </div>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Breakdown</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Clue</th>
                <th>Film</th>
                <th>Status</th>
                <th>Points</th>
              </tr>
            </thead>
            <tbody>
              {state.questions.map((q) => (
                <tr key={q.index}>
                  <td>{q.index + 1}</td>
                  <td style={{ fontSize: "1.3rem" }}>{q.emojis}</td>
                  <td>
                    {q.answer ? (
                      <div className="row" style={{ gap: "0.55rem", flexWrap: "nowrap" }}>
                        <MoviePosterThumb
                          posterPath={q.answer.posterPath}
                          alt={q.answer.title}
                        />
                        <span>
                          {q.answer.title}
                          {q.answer.year ? ` (${q.answer.year})` : ""}
                        </span>
                      </div>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td>
                    <span
                      className={`badge ${
                        q.status === "solved"
                          ? "badge-hit"
                          : q.status === "skipped"
                            ? "badge-skipped"
                            : "badge-miss"
                      }`}
                    >
                      {q.status}
                    </span>
                  </td>
                  <td>{q.scoreAwarded}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
