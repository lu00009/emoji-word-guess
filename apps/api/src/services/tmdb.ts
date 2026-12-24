import type { MovieOption } from "@emoji-movie-quiz/shared";

export interface TmdbService {
  searchMovies(query: string): Promise<MovieOption[]>;
}

interface TmdbSearchMovieResult {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
}

interface TmdbSearchResponse {
  results?: TmdbSearchMovieResult[];
}

export class HttpTmdbService implements TmdbService {
  constructor(
    private readonly readToken: string,
    private readonly apiKey: string
  ) {}

  async searchMovies(query: string): Promise<MovieOption[]> {
    const url = new URL("https://api.themoviedb.org/3/search/movie");
    url.searchParams.set("query", query);
    url.searchParams.set("include_adult", "false");
    url.searchParams.set("language", "en-US");
    url.searchParams.set("page", "1");

    const headers: Record<string, string> = {
      Accept: "application/json"
    };

    if (this.readToken) {
      headers.Authorization = `Bearer ${this.readToken}`;
    } else if (this.apiKey) {
      url.searchParams.set("api_key", this.apiKey);
    } else {
      throw new Error("TMDB credentials are not configured on the server");
    }

    const response = await fetch(url, { headers });
    if (!response.ok) {
      throw new Error(`TMDB search failed with status ${response.status}`);
    }

    const data = (await response.json()) as TmdbSearchResponse;
    return (data.results ?? []).slice(0, 8).map((movie) => ({
      tmdbId: movie.id,
      title: movie.title ?? movie.original_title ?? "Untitled",
      year: movie.release_date ? movie.release_date.slice(0, 4) : null,
      posterPath: movie.poster_path ?? null
    }));
  }
}
