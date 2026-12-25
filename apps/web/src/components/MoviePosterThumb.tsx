const TMDB_THUMB_BASE = "https://image.tmdb.org/t/p/w92";

export function MoviePosterThumb({
  posterPath,
  alt = ""
}: {
  posterPath: string | null | undefined;
  alt?: string;
}) {
  if (!posterPath) {
    return (
      <span className="poster-thumb-sm poster-placeholder" aria-hidden="true">
        🎬
      </span>
    );
  }

  return (
    <img
      src={`${TMDB_THUMB_BASE}${posterPath}`}
      alt={alt}
      className="poster-thumb-sm"
      loading="lazy"
    />
  );
}
