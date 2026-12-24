import { useCallback, useEffect, useState } from "react";
import type { LeaderboardResponse } from "@emoji-movie-quiz/shared";
import { apiRequestWithHeaders } from "../lib/api.js";

export function LeaderboardPage() {
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [xCacheHeader, setXCacheHeader] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLeaderboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequestWithHeaders<LeaderboardResponse>(
        "/api/leaderboard"
      );
      setData(res.data);
      setXCacheHeader(res.headers.get("X-Cache") ?? res.data.cache.status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leaderboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLeaderboard();
  }, [loadLeaderboard]);

  const cacheStatus = xCacheHeader ?? data?.cache.status ?? "MISS";

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row-between">
          <div>
            <h1 className="title">Leaderboard</h1>
            <p className="subtitle">Best score per player (cached for 60s)</p>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={loading}
            onClick={loadLeaderboard}
          >
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>

        {data && (
          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">X-Cache</div>
              <div className="stat-value">
                <span
                  className={`badge ${
                    cacheStatus === "HIT" ? "badge-hit" : "badge-miss"
                  }`}
                >
                  {cacheStatus}
                </span>
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Cache Hits</div>
              <div className="stat-value">{data.cache.hits}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Cache Misses</div>
              <div className="stat-value">{data.cache.misses}</div>
            </div>
          </div>
        )}

        {error && <div className="alert alert-error">{error}</div>}

        {loading && !data && <div className="muted">Loading leaderboard…</div>}

        {data && data.entries.length === 0 && (
          <div className="alert">
            No completed games yet. Finish a game to claim #1!
          </div>
        )}

        {data && data.entries.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Player</th>
                  <th>Best Score</th>
                  <th>Games</th>
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.userId}>
                    <td>
                      <strong>#{entry.rank}</strong>
                    </td>
                    <td>
                      <div className="row" style={{ gap: "0.5rem" }}>
                        {entry.pictureUrl && (
                          <img
                            src={entry.pictureUrl}
                            alt=""
                            className="avatar"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span>{entry.name}</span>
                      </div>
                    </td>
                    <td>
                      <strong>{entry.bestScore} pts</strong>
                    </td>
                    <td className="muted">{entry.gamesPlayed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
