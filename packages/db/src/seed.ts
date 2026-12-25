import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { and, isNull, notInArray } from "drizzle-orm";
import { createDb, puzzles } from "./index.js";

const rootEnvUrl = new URL("../../../.env", import.meta.url);
if (existsSync(rootEnvUrl)) {
  loadEnvFile(rootEnvUrl);
}

interface SeedFilm {
  emojis: string;
  queryTitle: string;
  expectedYear: number;
  genre: string;
  hint?: string;
}

const SEED_FILMS: SeedFilm[] = [
  // Action (10)
  { emojis: "👮‍♂️🏢🔫🎄", queryTitle: "Die Hard", expectedYear: 1988, genre: "Action", hint: "Part 1 (1988)" },
  { emojis: "🤖🕶️🏍️👍", queryTitle: "Terminator 2: Judgment Day", expectedYear: 1991, genre: "Action", hint: "Part 2 (1991)" },
  { emojis: "🤵🏻‍♂️🐶🚗🔫", queryTitle: "John Wick", expectedYear: 2014, genre: "Action", hint: "Part 1 (2014)" },
  { emojis: "🏜️🚛🔥🎸", queryTitle: "Mad Max: Fury Road", expectedYear: 2015, genre: "Action" },
  { emojis: "🦇🃏🌃🚗", queryTitle: "The Dark Knight", expectedYear: 2008, genre: "Action" },
  { emojis: "⚔️🛡️🏟️🏛️", queryTitle: "Gladiator", expectedYear: 2000, genre: "Action" },
  { emojis: "🦸🏻‍♂️🧤💎💥", queryTitle: "Avengers: Endgame", expectedYear: 2019, genre: "Action" },
  { emojis: "🕷️🕸️📸1️⃣", queryTitle: "Spider-Man", expectedYear: 2002, genre: "Action", hint: "Original (2002)" },
  { emojis: "🏴‍☠️⚓💀1️⃣", queryTitle: "Pirates of the Caribbean: The Curse of the Black Pearl", expectedYear: 2003, genre: "Action", hint: "Part 1 (2003)" },
  { emojis: "🤴🏾🐆🌍🟣", queryTitle: "Black Panther", expectedYear: 2018, genre: "Action", hint: "Part 1 (2018)" },

  // Animation (10)
  { emojis: "🦁👑🌅🌍", queryTitle: "The Lion King", expectedYear: 1994, genre: "Animation" },
  { emojis: "🐠🔍🌊🐢", queryTitle: "Finding Nemo", expectedYear: 2003, genre: "Animation" },
  { emojis: "🇯🇵👧🏻🐉🛁", queryTitle: "Spirited Away", expectedYear: 2001, genre: "Animation" },
  { emojis: "🤠🚀🧸1️⃣", queryTitle: "Toy Story", expectedYear: 1995, genre: "Animation", hint: "Part 1 (1995)" },
  { emojis: "🤖🌱🚀🌍", queryTitle: "WALL·E", expectedYear: 2008, genre: "Animation" },
  { emojis: "❄️👸🏼☃️🎶", queryTitle: "Frozen", expectedYear: 2013, genre: "Animation" },
  { emojis: "👨🏻‍🍳🐀🗼🍲", queryTitle: "Ratatouille", expectedYear: 2007, genre: "Animation" },
  { emojis: "👹🟢🫏1️⃣", queryTitle: "Shrek", expectedYear: 2001, genre: "Animation", hint: "Part 1 (2001)" },
  { emojis: "🐼🥋🥟🍜", queryTitle: "Kung Fu Panda", expectedYear: 2008, genre: "Animation", hint: "Part 1 (2008)" },
  { emojis: "👦🏽🎸💀🌼", queryTitle: "Coco", expectedYear: 2017, genre: "Animation" },

  // Comedy (10)
  { emojis: "🏠👦🏼🎄😱", queryTitle: "Home Alone", expectedYear: 1990, genre: "Comedy", hint: "Part 1 (1990)" },
  { emojis: "👻🚫🗽🔫", queryTitle: "Ghostbusters", expectedYear: 1984, genre: "Comedy", hint: "Original (1984)" },
  { emojis: "🥋👮🏾‍♂️👮🏻‍♂️💥", queryTitle: "Rush Hour", expectedYear: 1998, genre: "Comedy", hint: "Part 1 (1998)" },
  { emojis: "🕶️👽🔫1️⃣", queryTitle: "Men in Black", expectedYear: 1997, genre: "Comedy", hint: "Part 1 (1997)" },
  { emojis: "🤵🏻‍♂️🐯👶🎰", queryTitle: "The Hangover", expectedYear: 2009, genre: "Comedy", hint: "Part 1 (2009)" },
  { emojis: "👩🏼‍🤝‍👩🏻📓💅🩷", queryTitle: "Mean Girls", expectedYear: 2004, genre: "Comedy" },
  { emojis: "🎲🌴🦏🎮", queryTitle: "Jumanji: Welcome to the Jungle", expectedYear: 2017, genre: "Comedy" },
  { emojis: "🧝🏻‍♂️🍝🎄🗽", queryTitle: "Elf", expectedYear: 2003, genre: "Comedy" },
  { emojis: "👨🏻‍💼📺🎥⛵", queryTitle: "The Truman Show", expectedYear: 1998, genre: "Comedy" },
  { emojis: "👱🏻‍♀️🩷👠🏠", queryTitle: "Barbie", expectedYear: 2023, genre: "Comedy" },

  // Drama (10)
  { emojis: "⛓️🔨🌧️🕊️", queryTitle: "The Shawshank Redemption", expectedYear: 1994, genre: "Drama" },
  { emojis: "🏃🏻‍♂️🍫🦐🪶", queryTitle: "Forrest Gump", expectedYear: 1994, genre: "Drama" },
  { emojis: "🤡🕺🏻🌆🔫", queryTitle: "Joker", expectedYear: 2019, genre: "Drama", hint: "Part 1 (2019)" },
  { emojis: "🥊👨🏻🥩🪜", queryTitle: "Rocky", expectedYear: 1976, genre: "Drama", hint: "Part 1 (1976)" },
  { emojis: "🌹🤵🏻‍♂️🐴🍊", queryTitle: "The Godfather", expectedYear: 1972, genre: "Drama", hint: "Part 1 (1972)" },
  { emojis: "🐺💵📈🛥️", queryTitle: "The Wolf of Wall Street", expectedYear: 2013, genre: "Drama" },
  { emojis: "🥁🩸🎼👨🏻‍🏫", queryTitle: "Whiplash", expectedYear: 2014, genre: "Drama" },
  { emojis: "🇰🇷🏠🌧️🍑", queryTitle: "Parasite", expectedYear: 2019, genre: "Drama" },
  { emojis: "☢️💣🎩🔬", queryTitle: "Oppenheimer", expectedYear: 2023, genre: "Drama" },
  { emojis: "👨🏾‍💼👦🏾🧩💼", queryTitle: "The Pursuit of Happyness", expectedYear: 2006, genre: "Drama" },

  // Horror (10)
  { emojis: "🦈🏖️🚤😱", queryTitle: "Jaws", expectedYear: 1975, genre: "Horror" },
  { emojis: "🪓🚪❄️🏨", queryTitle: "The Shining", expectedYear: 1980, genre: "Horror" },
  { emojis: "👨🏾‍💼🍵🦌📸", queryTitle: "Get Out", expectedYear: 2017, genre: "Horror" },
  { emojis: "🤫👂👾🌽", queryTitle: "A Quiet Place", expectedYear: 2018, genre: "Horror", hint: "Part 1 (2018)" },
  { emojis: "🎈🤡🌧️⛵", queryTitle: "It", expectedYear: 2017, genre: "Horror", hint: "Part 1 (2017)" },
  { emojis: "😱🔪📞🎭", queryTitle: "Scream", expectedYear: 1996, genre: "Horror", hint: "Original (1996)" },
  { emojis: "👻👦🏼🔴🧥", queryTitle: "The Sixth Sense", expectedYear: 1999, genre: "Horror" },
  { emojis: "👩🏻‍🚀👽🥚🚀", queryTitle: "Alien", expectedYear: 1979, genre: "Horror", hint: "Part 1 (1979)" },
  { emojis: "✈️💀🪵🚗", queryTitle: "Final Destination", expectedYear: 2000, genre: "Horror", hint: "Part 1 (2000)" },
  { emojis: "🏚️👻👏🏻✝️", queryTitle: "The Conjuring", expectedYear: 2013, genre: "Horror", hint: "Part 1 (2013)" },

  // Romance (10)
  { emojis: "🚢🧊💔🎻", queryTitle: "Titanic", expectedYear: 1997, genre: "Romance" },
  { emojis: "💃🏻🕺🏻🎹🌟", queryTitle: "La La Land", expectedYear: 2016, genre: "Romance" },
  { emojis: "👴🏻👵🏻📓🌧️", queryTitle: "The Notebook", expectedYear: 2004, genre: "Romance" },
  { emojis: "💌🎩💃🏻💍", queryTitle: "Pride & Prejudice", expectedYear: 2005, genre: "Romance" },
  { emojis: "👩🏻‍🦰👠🛍️💎", queryTitle: "Pretty Woman", expectedYear: 1990, genre: "Romance" },
  { emojis: "🧛🏻‍♂️🐺👩🏻🍎", queryTitle: "Twilight", expectedYear: 2008, genre: "Romance", hint: "Part 1 (2008)" },
  { emojis: "📖⭐🏥💔", queryTitle: "The Fault in Our Stars", expectedYear: 2014, genre: "Romance" },
  { emojis: "👩🏻‍💼🦽🐝💛", queryTitle: "Me Before You", expectedYear: 2016, genre: "Romance" },
  { emojis: "👩🏻‍💼👨🏻‍💼💰💍", queryTitle: "Crazy Rich Asians", expectedYear: 2018, genre: "Romance" },
  { emojis: "📅☀️💔🎶", queryTitle: "500 Days of Summer", expectedYear: 2009, genre: "Romance" },

  // Sci-Fi (10)
  { emojis: "💊🕶️🖥️🥋", queryTitle: "The Matrix", expectedYear: 1999, genre: "Sci-Fi", hint: "Part 1 (1999)" },
  { emojis: "🌀😴⏳🏙️", queryTitle: "Inception", expectedYear: 2010, genre: "Sci-Fi" },
  { emojis: "👨🏻‍🚀🕳️🌌⏰", queryTitle: "Interstellar", expectedYear: 2014, genre: "Sci-Fi" },
  { emojis: "🦖🦕🌴🚙", queryTitle: "Jurassic Park", expectedYear: 1993, genre: "Sci-Fi", hint: "Part 1 (1993)" },
  { emojis: "🚗⚡️🕰️1️⃣", queryTitle: "Back to the Future", expectedYear: 1985, genre: "Sci-Fi", hint: "Part 1 (1985)" },
  { emojis: "👨🏻‍🚀🥔🔴🚀", queryTitle: "The Martian", expectedYear: 2015, genre: "Sci-Fi" },
  { emojis: "⭐⚔️🚀1️⃣", queryTitle: "Star Wars", expectedYear: 1977, genre: "Sci-Fi", hint: "Original (1977)" },
  { emojis: "🔵🌿🌳🚁", queryTitle: "Avatar", expectedYear: 2009, genre: "Sci-Fi", hint: "Part 1 (2009)" },
  { emojis: "🏜️🪱👁️🚀", queryTitle: "Dune", expectedYear: 2021, genre: "Sci-Fi", hint: "Part One (2021)" },
  { emojis: "👩🏻‍💼🥯👀🌀", queryTitle: "Everything Everywhere All at Once", expectedYear: 2022, genre: "Sci-Fi" }
];

interface TmdbMovieResult {
  id: number;
  title?: string;
  release_date?: string;
  poster_path?: string | null;
}

async function resolveMovieFromTmdb(
  film: SeedFilm,
  readToken: string,
  apiKey: string
): Promise<{ tmdbId: number; title: string; year: number | null; posterPath: string | null }> {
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
    year: Number.isFinite(parsedYear) ? parsedYear : null,
    posterPath: chosen.poster_path ?? null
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
  const seededTmdbIds: number[] = [];
  let seeded = 0;

  for (const film of SEED_FILMS) {
    const resolved = await resolveMovieFromTmdb(film, readToken, apiKey);
    seededTmdbIds.push(resolved.tmdbId);

    await db
      .insert(puzzles)
      .values({
        emojis: film.emojis,
        tmdbId: resolved.tmdbId,
        title: resolved.title,
        year: resolved.year,
        posterPath: resolved.posterPath,
        hint: film.hint ?? null,
        genre: film.genre,
        active: true,
        updatedAt: new Date()
      })
      .onConflictDoUpdate({
        target: puzzles.tmdbId,
        set: {
          emojis: film.emojis,
          title: resolved.title,
          year: resolved.year,
          posterPath: resolved.posterPath,
          hint: film.hint ?? null,
          genre: film.genre,
          active: true,
          updatedAt: new Date()
        }
      });

    seeded += 1;
    console.log(
      `[${seeded}/${SEED_FILMS.length}] [${film.genre}] ${film.emojis} -> ${resolved.title} (${resolved.year ?? "?"}) [TMDB ${resolved.tmdbId}]`
    );
  }

  if (seededTmdbIds.length > 0) {
    await db
      .update(puzzles)
      .set({ active: false, updatedAt: new Date() })
      .where(and(isNull(puzzles.createdBy), notInArray(puzzles.tmdbId, seededTmdbIds)));
  }

  console.log(`Seed complete: ${seeded} puzzles upserted across 7 genres.`);
}

main().catch((error) => {
  console.error("Seed failed:", error);
  process.exit(1);
});
