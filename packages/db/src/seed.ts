import { createDb, puzzles } from "./index.js";

interface SeedFilm {
  emojis: string;
  queryTitle: string;
  expectedYear: number;
}

const SEED_FILMS: SeedFilm[] = [
  { emojis: "🚢🧊💔🎻", queryTitle: "Titanic", expectedYear: 1997 },
  { emojis: "🦖🦕🌴🚙", queryTitle: "Jurassic Park", expectedYear: 1993 },
  { emojis: "🦁👑🌅🐗", queryTitle: "The Lion King", expectedYear: 1994 },
  { emojis: "💊🕶️🖥️🥋", queryTitle: "The Matrix", expectedYear: 1999 },
  { emojis: "🌀😴⏳🏙️", queryTitle: "Inception", expectedYear: 2010 },
  { emojis: "🎈🏠👴🐕", queryTitle: "Up", expectedYear: 2009 },
  { emojis: "🐠🔍🌊🐢", queryTitle: "Finding Nemo", expectedYear: 2003 },
  { emojis: "⚡️👓🦉🏰", queryTitle: "Harry Potter and the Philosopher's Stone", expectedYear: 2001 },
  { emojis: "🦇🃏🌃🚗", queryTitle: "The Dark Knight", expectedYear: 2008 },
  { emojis: "🚀🕳️🌌⏰", queryTitle: "Interstellar", expectedYear: 2014 },
  { emojis: "🤖🌱🚀🌍", queryTitle: "WALL·E", expectedYear: 2008 },
  { emojis: "❄️👸☃️🎶", queryTitle: "Frozen", expectedYear: 2013 },
  { emojis: "🚗⚡️🕰️🔥", queryTitle: "Back to the Future", expectedYear: 1985 },
  { emojis: "🤠🚀🧸📦", queryTitle: "Toy Story", expectedYear: 1995 },
  { emojis: "🦈🏖️🚤😱", queryTitle: "Jaws", expectedYear: 1975 },
  { emojis: "👨‍🍳🐀🇫🇷🍲", queryTitle: "Ratatouille", expectedYear: 2007 },
  { emojis: "🕷️🕸️🏙️📸", queryTitle: "Spider-Man", expectedYear: 2002 },
  { emojis: "⚔️🛡️🏟️🏛️", queryTitle: "Gladiator", expectedYear: 2000 },
  { emojis: "🥊🥩🏃‍♂️🪜", queryTitle: "Rocky", expectedYear: 1976 },
  { emojis: "👽🚲🌕📞", queryTitle: "E.T. the Extra-Terrestrial", expectedYear: 1982 },
  { emojis: "🏴‍☠️⚓️🧭💀", queryTitle: "Pirates of the Caribbean: The Curse of the Black Pearl", expectedYear: 2003 },
  { emojis: "🍫🏭🎫🧒", queryTitle: "Charlie and the Chocolate Factory", expectedYear: 2005 },
  { emojis: "🎻🦈🌴🏐", queryTitle: "Cast Away", expectedYear: 2000 },
  { emojis: "🏃‍♂️🍫🦐🪶", queryTitle: "Forrest Gump", expectedYear: 1994 },
  { emojis: "💍🌋🧙‍♂️🧝", queryTitle: "The Lord of the Rings: The Fellowship of the Ring", expectedYear: 2001 },
  { emojis: "⭐⚔️🤖🌌", queryTitle: "Star Wars", expectedYear: 1977 },
  { emojis: "👻🚫🏙️🔫", queryTitle: "Ghostbusters", expectedYear: 1984 },
  { emojis: "🧱🔨🏦🌧️", queryTitle: "The Shawshank Redemption", expectedYear: 1994 },
  { emojis: "👹🟢🐴🏰", queryTitle: "Shrek", expectedYear: 2001 },
  { emojis: "🐼🥋🍜🐉", queryTitle: "Kung Fu Panda", expectedYear: 2008 }
];

interface TmdbMovieResult {
  id: number;
  title?: string;
  release_date?: string;
}

async function resolveMovieFromTmdb(
  film: SeedFilm,
  readToken: string,
  apiKey: string
): Promise<{ tmdbId: number; title: string; year: number | null }> {
  const url = new URL("https://api.themoviedb.org/3/search/movie");
  url.searchParams.set("query", film.queryTitle);
  url.searchParams.set("year", String(film.expectedYear));
  url.searchParams.set("include_adult", "false");
  url.searchParams.set("language", "en-US");

  const headers: Record<string, string> = { Accept: "application/json" };
  if (readToken) {
    headers.Authorization = `Bearer ${readToken}`;
  } else {
    url.searchParams.set("api_key", apiKey);
  }

  const response = await fetch(url, { headers });
  if (!response.ok) {
    throw new Error(`TMDB lookup failed for "${film.queryTitle}" (${response.status})`);
  }

  const payload = (await response.json()) as { results?: TmdbMovieResult[] };
  const results = payload.results ?? [];
  const exactYearMatch = results.find(
    (movie) => movie.release_date?.startsWith(String(film.expectedYear))
  );
  const chosen = exactYearMatch ?? results[0];

  if (!chosen || !chosen.id || !chosen.title) {
    throw new Error(`Could not resolve TMDB movie for "${film.queryTitle}" (${film.expectedYear})`);
  }

  const parsedYear = chosen.release_date
    ? Number.parseInt(chosen.release_date.slice(0, 4), 10)
    : NaN;

  return {
    tmdbId: chosen.id,
    title: chosen.title,
    year: Number.isFinite(parsedYear) ? parsedYear : null
  };
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL ?? "";
  const readToken = process.env.TMDB_READ_TOKEN ?? "";
  const apiKey = process.env.TMDB_API_KEY ?? "";

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required to run db:seed");
  }
  if (!readToken && !apiKey) {
    throw new Error("TMDB_READ_TOKEN or TMDB_API_KEY is required so TMDB IDs come from the TMDB API");
  }

  const db = createDb(databaseUrl);
  let seeded = 0;

  for (const film of SEED_FILMS) {
    const resolved = await resolveMovieFromTmdb(film, readToken, apiKey);
    await db
      .insert(puzzles)
      .values({
        emojis: film.emojis,
        tmdbId: resolved.tmdbId,
        title: resolved.title,
        year: resolved.year,
        active: true,
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: puzzles.tmdbId,
        set: {
          emojis: film.emojis,
          title: resolved.title,
          year: resolved.year,
          active: true,
          updatedAt: new Date()
        }
      });

    seeded += 1;
    console.log(`[${seeded}/${SEED_FILMS.length}] ${film.emojis} -> ${resolved.title} (${resolved.year ?? "?"}) [TMDB ${resolved.tmdbId}]`);
  }

  console.log(`Seed complete: ${seeded} puzzles upserted.`);
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
