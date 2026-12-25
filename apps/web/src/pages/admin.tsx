import { useCallback, useEffect, useState, type FormEvent } from "react";
import type {
  AdminPuzzle,
  DiscoverMovieCandidate,
  MovieOption
} from "@emoji-movie-quiz/shared";
import { MovieAutocomplete } from "../components/MovieAutocomplete.js";
import { MoviePosterThumb } from "../components/MoviePosterThumb.js";
import { apiRequest } from "../lib/api.js";

interface DraftRow {
  emojis: string;
  hint: string;
  genre: string;
}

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
  const [posterPath, setPosterPath] = useState("");
  const [hint, setHint] = useState("");
  const [genre, setGenre] = useState("");
  const [active, setActive] = useState(true);
  const [resetKey, setResetKey] = useState(0);

  const [discoverPage, setDiscoverPage] = useState(1);
  const [discoverLoading, setDiscoverLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [discoverResults, setDiscoverResults] = useState<DiscoverMovieCandidate[]>([]);
  const [drafts, setDrafts] = useState<Record<number, DraftRow>>({});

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
    setPosterPath("");
    setHint("");
    setGenre("");
    setActive(true);
    setResetKey((k) => k + 1);
  };

  const handleSelectMovie = (movie: MovieOption | null) => {
    if (!movie) return;
    setTmdbId(String(movie.tmdbId));
    setTitle(movie.title);
    setYear(movie.year ?? "");
    setPosterPath(movie.posterPath ?? "");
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
      posterPath: posterPath.trim() ? posterPath.trim() : null,
      hint: hint.trim() ? hint.trim() : null,
      genre: genre.trim() ? genre.trim() : null,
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
    setPosterPath(puzzle.posterPath ?? "");
    setHint(puzzle.hint ?? "");
    setGenre(puzzle.genre ?? "");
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

  const loadDiscoverPage = async (pageToLoad: number) => {
    setDiscoverLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ page: number; results: DiscoverMovieCandidate[] }>(
        `/api/admin/tmdb/discover?page=${pageToLoad}`
      );
      setDiscoverPage(res.page);
      setDiscoverResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load TMDB popular movies");
    } finally {
      setDiscoverLoading(false);
    }
  };

  const updateDraft = (id: number, patch: Partial<DraftRow>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: {
        emojis: prev[id]?.emojis ?? "",
        hint: prev[id]?.hint ?? "",
        genre: prev[id]?.genre ?? "",
        ...patch
      }
    }));
  };

  const readyToImport = discoverResults.filter(
    (movie) => !movie.alreadyAdded && (drafts[movie.tmdbId]?.emojis.trim().length ?? 0) > 0
  );

  const handleBulkImport = async () => {
    if (readyToImport.length === 0) return;
    setImporting(true);
    setError(null);
    setMessage(null);

    try {
      const payload = {
        puzzles: readyToImport.map((movie) => {
          const draft = drafts[movie.tmdbId]!;
          return {
            emojis: draft.emojis.trim(),
            tmdbId: movie.tmdbId,
            title: movie.title,
            year: movie.year ? Number.parseInt(movie.year, 10) : null,
            posterPath: movie.posterPath ?? null,
            hint: draft.hint.trim() ? draft.hint.trim() : null,
            genre: draft.genre.trim() ? draft.genre.trim() : null,
            active: true
          };
        })
      };

      const res = await apiRequest<{ createdCount: number }>("/api/admin/puzzles/bulk", {
        method: "POST",
        body: JSON.stringify(payload)
      });

      setMessage(`Imported ${res.createdCount} new puzzle(s).`);
      setDrafts((prev) => {
        const next = { ...prev };
        for (const m of readyToImport) {
          delete next[m.tmdbId];
        }
        return next;
      });
      await Promise.all([loadPuzzles(), loadDiscoverPage(discoverPage)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk import failed");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row-between">
          <div>
            <h1 className="title">Admin Puzzles</h1>
            <p className="subtitle">
              Add, edit, or bulk-import emoji movie puzzles ({puzzles.length} total)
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
              placeholder="Search TMDB to auto-fill title, year, poster & TMDB ID…"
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

            <div>
              <label className="field-label" htmlFor="puzzle-hint">
                Optional Part / Year Hint
              </label>
              <input
                id="puzzle-hint"
                className="input"
                value={hint}
                onChange={(e) => setHint(e.target.value)}
                placeholder="Part 1 (2001)"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="puzzle-genre">
                Genre
              </label>
              <input
                id="puzzle-genre"
                className="input"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                placeholder="Sci-Fi"
              />
            </div>

            <div>
              <label className="field-label" htmlFor="puzzle-poster">
                TMDB Poster Path
              </label>
              <input
                id="puzzle-poster"
                className="input"
                value={posterPath}
                onChange={(e) => setPosterPath(e.target.value)}
                placeholder="/9xjZS2rlVxm8SFx8kPC3aIGCOYQ.jpg"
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
        <div className="row-between">
          <div>
            <h2 style={{ margin: 0, fontSize: "1.1rem" }}>
              Discover Popular (TMDB)
            </h2>
            <p className="subtitle">
              Add emojis next to popular films you want, then import them live in one click.
            </p>
          </div>
          <div className="row" style={{ gap: "0.45rem" }}>
            {discoverResults.length > 0 && discoverPage > 1 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={discoverLoading}
                onClick={() => loadDiscoverPage(discoverPage - 1)}
              >
                ← Prev
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={discoverLoading}
              onClick={() =>
                loadDiscoverPage(discoverResults.length > 0 ? discoverPage : 1)
              }
            >
              {discoverLoading
                ? "Loading…"
                : discoverResults.length > 0
                  ? `Reload Page ${discoverPage}`
                  : "Discover Popular Movies"}
            </button>
            {discoverResults.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={discoverLoading}
                onClick={() => loadDiscoverPage(discoverPage + 1)}
              >
                Next →
              </button>
            )}
          </div>
        </div>

        {discoverResults.length > 0 && (
          <div className="stack">
            {discoverResults.map((movie) => {
              const draft = drafts[movie.tmdbId] ?? { emojis: "", hint: "", genre: "" };
              return (
                <div key={movie.tmdbId} className="discover-row">
                  <div className="row" style={{ gap: "0.75rem", flex: 1, flexWrap: "nowrap" }}>
                    <MoviePosterThumb posterPath={movie.posterPath} alt={movie.title} />
                    <div>
                      <div style={{ fontWeight: 700 }}>
                        {movie.title} {movie.year ? `(${movie.year})` : ""}
                      </div>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        TMDB #{movie.tmdbId}
                      </div>
                    </div>
                  </div>

                  {movie.alreadyAdded ? (
                    <div>
                      <span className="badge badge-hit">Already in DB</span>
                    </div>
                  ) : (
                    <div className="discover-inputs">
                      <input
                        className="input"
                        placeholder="Emojis (e.g. 🦁👑)"
                        value={draft.emojis}
                        onChange={(e) =>
                          updateDraft(movie.tmdbId, { emojis: e.target.value })
                        }
                      />
                      <input
                        className="input"
                        placeholder="Optional hint"
                        value={draft.hint}
                        onChange={(e) =>
                          updateDraft(movie.tmdbId, { hint: e.target.value })
                        }
                      />
                      <input
                        className="input"
                        placeholder="Genre"
                        value={draft.genre}
                        onChange={(e) =>
                          updateDraft(movie.tmdbId, { genre: e.target.value })
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}

            <button
              type="button"
              className="btn btn-primary"
              disabled={readyToImport.length === 0 || importing}
              onClick={handleBulkImport}
            >
              {importing
                ? "Importing…"
                : `Import ${readyToImport.length} Selected Puzzle(s)`}
            </button>
          </div>
        )}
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
                  <th>Genre</th>
                  <th>Hint</th>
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
                    <td className="muted">{puzzle.genre ?? "—"}</td>
                    <td className="muted">{puzzle.hint ?? "—"}</td>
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
