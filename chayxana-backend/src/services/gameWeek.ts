/** Azərbaycan vaxtı; yay vaxtına keçid yoxdur. */
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The week a moment belongs to, named after its Monday ("2026-12-28"). It
 * starts on Monday at 00:00 in Baku.
 */
export function gameWeekId(now: Date): string {
  const local = new Date(now.getTime() + BAKU_OFFSET_MS);
  const daysSinceMonday = (local.getUTCDay() + 6) % 7;
  return new Date(local.getTime() - daysSinceMonday * DAY_MS).toISOString().slice(0, 10);
}

/**
 * Weekly results live in `domino365WeeklyStats/{week}/players/{uid}`, so every
 * week starts empty and only one collection has to be sorted.
 */
export const WEEKLY_STATS = "domino365WeeklyStats";
/** The same for Domino 101, which has a ranking of its own but no rewards. */
export const WEEKLY_STATS_101 = "domino101WeeklyStats";
export const WEEKLY_PLAYERS = "players";
