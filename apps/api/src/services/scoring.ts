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
