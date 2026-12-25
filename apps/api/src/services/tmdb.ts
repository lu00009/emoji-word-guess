import type { MovieOption } from "@emoji-movie-quiz/shared";

export interface TmdbDiscoverResult extends MovieOption {
  overview: string;
}

export interface TmdbService {
  searchMovies(query: string): Promise<MovieOption[]>;
  getMoviePoster?(tmdbId: number): Promise<string | null>;
  getMovieTitles?(tmdbId: number): Promise<{ title: string; originalTitle: string | null } | null>;
  discoverPopularMovies?(page?: number): Promise<TmdbDiscoverResult[]>;
}

interface TmdbSearchMovieResult {
  id: number;
  title?: string;
  original_title?: string;
  release_date?: string;
  poster_path?: string | null;
  overview?: string;
}

interface TmdbSearchResponse {
  results?: TmdbSearchMovieResult[];
}

export class HttpTmdbService implements TmdbService {
  constructor(
    private readonly readToken: string,
    private readonly apiKey: string
  ) {}

  private async fetchJson<T>(url: URL, errorPrefix: string): Promise<T> {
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
      throw new Error(`${errorPrefix} with status ${response.status}`);
    }

    return (await response.json()) as T;
  }

  private mapMovieOption(movie: TmdbSearchMovieResult): MovieOption {
    return {
      tmdbId: movie.id,
      title: movie.title ?? movie.original_title ?? "Untitled",
      year: movie.release_date ? movie.release_date.slice(0, 4) : null,
      posterPath: movie.poster_path ?? null
    };
  }

  async searchMovies(query: string): Promise<MovieOption[]> {
    const url = new URL("https://api.themoviedb.org/3/search/movie");
    url.searchParams.set("query", query);
    url.searchParams.set("include_adult", "false");
    url.searchParams.set("language", "en-US");
    url.searchParams.set("page", "1");

    const data = await this.fetchJson<TmdbSearchResponse>(url, "TMDB search failed");
    return (data.results ?? []).slice(0, 8).map((movie) => this.mapMovieOption(movie));
  }

  async getMoviePoster(tmdbId: number): Promise<string | null> {
    if (!this.readToken && !this.apiKey) {
      return null;
    }

    try {
      const url = new URL(`https://api.themoviedb.org/3/movie/${tmdbId}`);
      url.searchParams.set("language", "en-US");
      const data = await this.fetchJson<{ poster_path?: string | null }>(
        url,
        "TMDB movie lookup failed"
      );
      return data.poster_path ?? null;
    } catch {
      return null;
    }
  }

  async getMovieTitles(
    tmdbId: number
  ): Promise<{ title: string; originalTitle: string | null } | null> {
    if (!this.readToken && !this.apiKey) {
      return null;
    }

    try {
      const url = new URL(`https://api.themoviedb.org/3/movie/${tmdbId}`);
      url.searchParams.set("language", "en-US");
      const data = await this.fetchJson<{ title?: string; original_title?: string }>(
        url,
        "TMDB movie title lookup failed"
      );
      if (!data.title && !data.original_title) {
        return null;
      }
      return {
        title: data.title ?? data.original_title ?? "",
        originalTitle: data.original_title ?? null
      };
    } catch {
      return null;
    }
  }

  async discoverPopularMovies(page = 1): Promise<TmdbDiscoverResult[]> {
    const url = new URL("https://api.themoviedb.org/3/movie/popular");
    url.searchParams.set("language", "en-US");
    url.searchParams.set("page", String(Math.max(1, page)));

    const data = await this.fetchJson<TmdbSearchResponse>(
      url,
      "TMDB popular lookup failed"
    );
    return (data.results ?? []).map((movie) => ({
      ...this.mapMovieOption(movie),
      overview: movie.overview ?? ""
    }));
  }
}
