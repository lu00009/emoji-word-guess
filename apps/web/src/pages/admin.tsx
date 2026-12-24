import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { AdminPuzzle, MovieOption } from "@emoji-movie-quiz/shared";
import { MovieAutocomplete } from "../components/MovieAutocomplete.js";
import { apiRequest } from "../lib/api.js";

export function AdminPage() {
  const [puzzles, setPuzzles] = useState<AdminPuzzle[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [emojis, setEmojis] = useState("");
  const [tmdbId, setTmdbId] = useState("");
  const [title, setTitle] = useState("");
  const [year, setYear] = useState("");
  const [active, setActive] = useState(true);
  const [resetKey, setResetKey] = useState(0);

  const loadPuzzles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ puzzles: AdminPuzzle[] }>(
        "/api/admin/puzzles"
      );
      setPuzzles(res.puzzles);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load puzzles");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPuzzles();
  }, [loadPuzzles]);

  const resetForm = () => {
    setEditingId(null);
    setEmojis("");
    setTmdbId("");
    setTitle("");
    setYear("");
    setActive(true);
    setResetKey((k) => k + 1);
  };

  const handleSelectMovie = (movie: MovieOption) => {
    setTmdbId(String(movie.tmdbId));
    setTitle(movie.title);
    setYear(movie.year ?? "");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);

    const payload = {
      emojis: emojis.trim(),
      tmdbId: Number.parseInt(tmdbId, 10),
      title: title.trim(),
      year: year.trim() ? Number.parseInt(year, 10) : null,
      active
    };

    try {
      if (editingId) {
        await apiRequest(`/api/admin/puzzles/${editingId}`, {
          method: "PUT",
          body: JSON.stringify(payload)
        });
        setMessage("Puzzle updated.");
      } else {
        await apiRequest("/api/admin/puzzles", {
          method: "POST",
          body: JSON.stringify(payload)
        });
        setMessage("Puzzle added.");
      }
      resetForm();
      await loadPuzzles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save puzzle");
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (puzzle: AdminPuzzle) => {
    setEditingId(puzzle.id);
    setEmojis(puzzle.emojis);
    setTmdbId(String(puzzle.tmdbId));
    setTitle(puzzle.title);
    setYear(puzzle.year ? String(puzzle.year) : "");
    setActive(puzzle.active);
    setError(null);
    setMessage(null);
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setMessage(null);
    try {
      await apiRequest(`/api/admin/puzzles/${id}`, { method: "DELETE" });
      setMessage("Puzzle deleted.");
      if (editingId === id) {
        resetForm();
      }
      await loadPuzzles();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete puzzle");
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row-between">
          <div>
            <h1 className="title">Admin Puzzles</h1>
            <p className="subtitle">
              Add, edit, or delete emoji movie puzzles ({puzzles.length} total)
            </p>
          </div>
          {editingId && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={resetForm}
            >
              Cancel Edit
            </button>
          )}
        </div>

        {error && <div className="alert alert-error">{error}</div>}
        {message && <div className="alert alert-success">{message}</div>}

        <form className="stack" onSubmit={handleSubmit}>
          <div>
            <label className="field-label">Find Film via TMDB</label>
            <MovieAutocomplete
              onSelect={handleSelectMovie}
              resetKey={resetKey}
              placeholder="Search TMDB to auto-fill title, year & TMDB ID…"
            />
          </div>

          <div className="form-grid two">
            <div>
              <label className="field-label" htmlFor="puzzle-emojis">
                Emoji Clue
              </label>
              <input
                id="puzzle-emojis"
                className="input"
                value={emojis}
                onChange={(e) => setEmojis(e.target.value)}
                placeholder="🚢🧊💔"
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="puzzle-tmdb">
                TMDB ID
              </label>
              <input
                id="puzzle-tmdb"
                className="input"
                type="number"
                value={tmdbId}
                onChange={(e) => setTmdbId(e.target.value)}
                placeholder="597"
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="puzzle-title">
                Title
              </label>
              <input
                id="puzzle-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Titanic"
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="puzzle-year">
                Release Year
              </label>
              <input
                id="puzzle-year"
                className="input"
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                placeholder="1997"
              />
            </div>
          </div>

          <label className="row" style={{ gap: "0.5rem", fontSize: "0.9rem" }}>
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            <span>Active in game rotation</span>
          </label>

          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving}
          >
            {saving
              ? "Saving…"
              : editingId
                ? "Update Puzzle"
                : "Add Puzzle"}
          </button>
        </form>
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0, fontSize: "1.1rem" }}>All Puzzles</h2>
        {loading && <div className="muted">Loading puzzles…</div>}
        {!loading && puzzles.length === 0 && (
          <div className="muted">No puzzles yet. Add one above or run db:seed.</div>
        )}
        {puzzles.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Emojis</th>
                  <th>Film</th>
                  <th>TMDB ID</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {puzzles.map((puzzle) => (
                  <tr key={puzzle.id}>
                    <td style={{ fontSize: "1.3rem" }}>{puzzle.emojis}</td>
                    <td>
                      {puzzle.title}
                      {puzzle.year ? ` (${puzzle.year})` : ""}
                    </td>
                    <td className="muted">{puzzle.tmdbId}</td>
                    <td>
                      <span
                        className={`badge ${
                          puzzle.active ? "badge-hit" : "badge-miss"
                        }`}
                      >
                        {puzzle.active ? "Active" : "Hidden"}
                      </span>
                    </td>
                    <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <div className="row" style={{ justifyContent: "flex-end", gap: "0.35rem" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleEdit(puzzle)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => handleDelete(puzzle.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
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
