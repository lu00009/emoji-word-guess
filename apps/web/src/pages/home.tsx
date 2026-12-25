import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { GameStateResponse } from "@emoji-movie-quiz/shared";
import { apiRequest } from "../lib/api.js";
import { useAuth } from "../lib/auth.js";

interface RecentGame {
  id: string;
  status: "in_progress" | "completed";
  score: number;
  currentIndex: number;
  startedAt: string;
  completedAt: string | null;
}

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [recentGames, setRecentGames] = useState<RecentGame[]>([]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiRequest<{ games: RecentGame[] }>("/api/games/recent")
      .then((res) => {
        if (!cancelled) {
          setRecentGames(res.games);
        }
      })
      .catch(() => {
        // non-blocking
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleStartGame = async () => {
    setStarting(true);
    setError(null);
    try {
      const state = await apiRequest<GameStateResponse>("/api/games", {
        method: "POST"
      });
      navigate(`/game/${state.game.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start game");
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row-between">
          <div>
            <h1 className="title">Welcome, {user?.name ?? "Player"}</h1>
            <p className="subtitle">
              10 random films · 3 tries each · 180 seconds total play time
            </p>
          </div>
          {user?.role === "admin" && <span className="badge badge-admin">Admin</span>}
        </div>

        <div className="section-label">Game Rules</div>
        <div className="stats-grid">
          <div className="stat-box tone-slate">
            <div className="stat-top">
              <span className="stat-icon" aria-hidden="true">
                🎞️
              </span>
              <span className="stat-value">10</span>
            </div>
            <div className="stat-label">Puzzles per Game</div>
          </div>
          <div className="stat-box tone-green">
            <div className="stat-top">
              <span className="stat-icon" aria-hidden="true">
                ⚡
              </span>
              <span className="stat-value">3</span>
            </div>
            <div className="stat-label">Tries per Film</div>
          </div>
          <div className="stat-box tone-butter">
            <div className="stat-top">
              <span className="stat-icon" aria-hidden="true">
                ⏱️
              </span>
              <span className="stat-value">180s</span>
            </div>
            <div className="stat-label">Total Play Timer</div>
          </div>
          <div className="stat-box tone-lime">
            <div className="stat-top">
              <span className="stat-icon" aria-hidden="true">
                🏆
              </span>
              <span className="stat-value">+3/s</span>
            </div>
            <div className="stat-label">Speed Bonus</div>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={starting}
          onClick={handleStartGame}
        >
          {starting ? "Starting game…" : "Start New Game"}
        </button>

        <div className="row">
          <Link to="/leaderboard" className="btn btn-secondary" style={{ flex: 1 }}>
            View Leaderboard
          </Link>
          {user?.role === "admin" && (
            <Link to="/admin" className="btn btn-secondary" style={{ flex: 1 }}>
              Manage Puzzles
            </Link>
          )}
        </div>
      </div>

      {recentGames.length > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0, fontSize: "1.1rem" }}>Your Recent Games</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {recentGames.map((g) => (
                  <tr key={g.id}>
                    <td>
                      <span
                        className={`badge ${
                          g.status === "completed" ? "badge-hit" : "badge-miss"
                        }`}
                      >
                        {g.status === "completed" ? "Finished" : "In progress"}
                      </span>
                    </td>
                    <td>{g.score} pts</td>
                    <td className="muted">
                      {new Date(g.startedAt).toLocaleDateString()}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <Link
                        className="btn btn-secondary btn-sm"
                        to={
                          g.status === "completed"
                            ? `/results/${g.id}`
                            : `/game/${g.id}`
                        }
                      >
                        {g.status === "completed" ? "Results" : "Resume"}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
