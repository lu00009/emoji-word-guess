import { useEffect, useRef, useState } from "react";
import type { MovieOption } from "@emoji-movie-quiz/shared";
import { apiRequest } from "../lib/api.js";

interface MovieAutocompleteProps {
  onSelect: (movie: MovieOption) => void;
  disabled?: boolean;
  disabledIds?: number[];
  placeholder?: string;
  resetKey?: string | number;
}

export function MovieAutocomplete({
  onSelect,
  disabled = false,
  disabledIds = [],
  placeholder = "Search a movie title…",
  resetKey
}: MovieAutocompleteProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MovieOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    setQuery("");
    setResults([]);
    setOpen(false);
    setError(null);
  }, [resetKey]);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setOpen(false);
      setError(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{ results: MovieOption[] }>(
          `/api/movies/search?q=${encodeURIComponent(trimmed)}`
        );
        if (!cancelled) {
          setResults(res.results);
          setOpen(true);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Search failed");
          setResults([]);
          setOpen(true);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleChoose = (movie: MovieOption) => {
    setOpen(false);
    setQuery(`${movie.title}${movie.year ? ` (${movie.year})` : ""}`);
    onSelect(movie);
  };

  return (
    <div className="autocomplete" ref={containerRef}>
      <input
        type="text"
        className="input"
        value={query}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => {
          if (results.length > 0) {
            setOpen(true);
          }
        }}
        aria-label="Search movie title"
      />

      {open && !disabled && (
        <div className="dropdown" role="listbox">
          {loading && <div className="dropdown-item muted">Searching TMDB…</div>}
          {!loading && error && (
            <div className="dropdown-item" style={{ color: "var(--danger)" }}>
              {error}
            </div>
          )}
          {!loading && !error && results.length === 0 && (
            <div className="dropdown-item muted">No matching films found</div>
          )}
          {!loading &&
            !error &&
            results.map((movie) => {
              const alreadyTried = disabledIds.includes(movie.tmdbId);
              return (
                <button
                  key={movie.tmdbId}
                  type="button"
                  role="option"
                  disabled={alreadyTried}
                  className="dropdown-item"
                  onClick={() => handleChoose(movie)}
                >
                  <span>{movie.title}</span>
                  <span className="muted">
                    {movie.year ?? "—"}
                    {alreadyTried ? " (tried)" : ""}
                  </span>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
