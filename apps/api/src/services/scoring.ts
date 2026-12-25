import { GAME_CONSTANTS } from "@emoji-movie-quiz/shared";

export function getRemainingSeconds(expiresAt: Date, now: Date = new Date()): number {
  const diffMs = expiresAt.getTime() - now.getTime();
  if (diffMs <= 0) {
    return 0;
  }
  return Math.min(
    GAME_CONSTANTS.SECONDS_PER_QUESTION,
    Math.ceil(diffMs / 1000)
  );
}

export function isQuestionExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return now.getTime() >= expiresAt.getTime();
}

export function getGameRemainingMs(
  game: { remainingMs: number; timerStartedAt: Date | null },
  now: Date = new Date()
): number {
  if (!game.timerStartedAt) {
    return Math.max(0, game.remainingMs);
  }
  const elapsedMs = Math.max(0, now.getTime() - game.timerStartedAt.getTime());
  return Math.max(0, game.remainingMs - elapsedMs);
}

export function getQuestionSpeedRemainingSeconds(
  startedAt: Date | null,
  now: Date = new Date()
): number {
  if (!startedAt) {
    return 0;
  }
  const elapsedSeconds = Math.max(
    0,
    Math.floor((now.getTime() - startedAt.getTime()) / 1000)
  );
  return Math.max(0, GAME_CONSTANTS.SECONDS_PER_QUESTION - elapsedSeconds);
}

export function normalizeMovieTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the\s+(?=\S)/, "");
}

export function calculateCorrectScore(remainingSeconds: number): number {
  const clampedSeconds = Math.max(
    0,
    Math.min(GAME_CONSTANTS.SECONDS_PER_QUESTION, Math.floor(remainingSeconds))
  );
  return (
    GAME_CONSTANTS.BASE_CORRECT_POINTS +
    clampedSeconds * GAME_CONSTANTS.POINTS_PER_SECOND_LEFT
  );
}
