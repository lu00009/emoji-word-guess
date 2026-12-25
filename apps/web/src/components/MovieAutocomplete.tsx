import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent as ReactKeyboardEvent
} from "react";
import type { MovieOption } from "@emoji-movie-quiz/shared";
import { apiRequest } from "../lib/api.js";
import { MoviePosterThumb } from "./MoviePosterThumb.js";

interface MovieAutocompleteProps {
  onSelect: (movie: MovieOption | null) => void;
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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isFocusedRef = useRef(false);
  const shouldSearchRef = useRef(false);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<MovieOption[]>([]);
  const [activeIndex, setActiveIndex] = useState(-1);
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
        isFocusedRef.current = false;
        setOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        setActiveIndex(-1);
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleEscape);
    };
  }, []);

  useEffect(() => {
    shouldSearchRef.current = false;
    setQuery("");
    setResults([]);
    setActiveIndex(-1);
    setOpen(false);
    setError(null);
    setLoading(false);
  }, [resetKey]);

  useEffect(() => {
    if (!shouldSearchRef.current || !isFocusedRef.current) {
      return;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setActiveIndex(-1);
      setOpen(false);
      setError(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      if (!isFocusedRef.current || controller.signal.aborted) {
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const res = await apiRequest<{ results: MovieOption[] }>(
          `/api/movies/search?q=${encodeURIComponent(trimmed)}`,
          { signal: controller.signal }
        );
        if (!controller.signal.aborted && isFocusedRef.current && shouldSearchRef.current) {
          setResults(res.results);
          setActiveIndex(-1);
          setOpen(true);
        }
      } catch (err) {
        if (!controller.signal.aborted && isFocusedRef.current && shouldSearchRef.current) {
          setError(err instanceof Error ? err.message : "Search failed");
          setResults([]);
          setActiveIndex(-1);
          setOpen(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 220);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleChoose = (movie: MovieOption) => {
    shouldSearchRef.current = false;
    setOpen(false);
    setResults([]);
    setActiveIndex(-1);
    setError(null);
    setLoading(false);
    setQuery(`${movie.title}${movie.year ? ` (${movie.year})` : ""}`);
    onSelect(movie);
  };

  const handleBlur = (event: FocusEvent<HTMLInputElement>) => {
    if (
      containerRef.current &&
      event.relatedTarget instanceof Node &&
      containerRef.current.contains(event.relatedTarget)
    ) {
      return;
    }
    isFocusedRef.current = false;
    setOpen(false);
    setActiveIndex(-1);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) return;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      for (let step = 1; step <= results.length; step += 1) {
        const nextIdx = (activeIndex + step) % results.length;
        if (!disabledIds.includes(results[nextIdx]!.tmdbId)) {
          setActiveIndex(nextIdx);
          return;
        }
      }
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      for (let step = 1; step <= results.length; step += 1) {
        const nextIdx =
          activeIndex <= 0
            ? results.length - step
            : (activeIndex - step + results.length) % results.length;
        if (!disabledIds.includes(results[nextIdx]!.tmdbId)) {
          setActiveIndex(nextIdx);
          return;
        }
      }
    } else if (event.key === "Enter" && activeIndex >= 0 && activeIndex < results.length) {
      const chosen = results[activeIndex];
      if (chosen && !disabledIds.includes(chosen.tmdbId)) {
        event.preventDefault();
        handleChoose(chosen);
      }
    }
  };

  return (
    <div className="autocomplete" ref={containerRef}>
      <input
        ref={inputRef}
        type="text"
        className="input"
        value={query}
        disabled={disabled}
        placeholder={placeholder}
        autoComplete="off"
        onChange={(e) => {
          isFocusedRef.current = document.activeElement === inputRef.current;
          shouldSearchRef.current = true;
          setQuery(e.target.value);
          onSelect(null);
        }}
        onFocus={() => {
          isFocusedRef.current = true;
          if (shouldSearchRef.current && results.length > 0) {
            setOpen(true);
          }
        }}
        onBlur={handleBlur}
        onKeyDown={handleInputKeyDown}
        aria-label="Search movie title"
      />

      {open && !disabled && (
        <div
          className="dropdown"
          role="listbox"
          onMouseDown={(e) => e.preventDefault()}
        >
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
            results.map((movie, idx) => {
              const alreadyTried = disabledIds.includes(movie.tmdbId);
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={movie.tmdbId}
                  type="button"
                  role="option"
                  aria-selected={isHighlighted}
                  disabled={alreadyTried}
                  className={`dropdown-item${isHighlighted ? " active" : ""}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => handleChoose(movie)}
                >
                  <span className="dropdown-movie-info">
                    <MoviePosterThumb posterPath={movie.posterPath} />
                    <span>{movie.title}</span>
                  </span>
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
