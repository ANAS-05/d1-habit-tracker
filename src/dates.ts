import type { HabitRow } from "./types";

const MS_PER_DAY = 86_400_000;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parses a strict 'YYYY-MM-DD' date into an integer UTC day index.
 * Returns null if the format is wrong or the date rolls over (e.g. '2026-02-30').
 */
export function toUtcDayNumber(dateStr: string): number | null {
  const match = ISO_DATE_RE.exec(dateStr);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return Math.floor(utcMs / MS_PER_DAY);
}

/**
 * Returns (laterDate - earlierDate) in whole calendar days.
 */
export function diffCalendarDays(earlierDate: string, laterDate: string): number {
  const earlierDay = toUtcDayNumber(earlierDate);
  const laterDay = toUtcDayNumber(laterDate);
  if (earlierDay === null || laterDay === null) {
    throw new Error("Invalid ISO date passed to diffCalendarDays.");
  }
  return laterDay - earlierDay;
}

export type StreakDecision =
  | { ok: true; nextCurrentStreak: number; nextBestStreak: number }
  | { ok: false; status: 409; message: string };

/**
 * Computes the next streak values given a habit's current state and a new `logDate`.
 */
export function computeNextStreak(
  habit: Pick<HabitRow, "current_streak" | "best_streak" | "last_logged_date">,
  logDate: string,
): StreakDecision {
  if (habit.last_logged_date === null) {
    return {
      ok: true,
      nextCurrentStreak: 1,
      nextBestStreak: Math.max(habit.best_streak, 1),
    };
  }

  const dayDiff = diffCalendarDays(habit.last_logged_date, logDate);

  if (dayDiff === 0) {
    return { ok: false, status: 409, message: `Habit already logged for ${logDate}.` };
  }

  if (dayDiff < 0) {
    return {
      ok: false,
      status: 409,
      message: `Cannot log ${logDate} because it is earlier than last_logged_date (${habit.last_logged_date}).`,
    };
  }

  const nextCurrentStreak = dayDiff === 1 ? habit.current_streak + 1 : 1;
  return {
    ok: true,
    nextCurrentStreak,
    nextBestStreak: Math.max(habit.best_streak, nextCurrentStreak),
  };
}

/**
 * Recomputes streak summary from chronologically sorted ('YYYY-MM-DD' ASC) log dates.
 */
export function recomputeStreakFromDates(sortedDatesAsc: string[]): {
  currentStreak: number;
  bestStreak: number;
  lastLoggedDate: string | null;
} {
  if (sortedDatesAsc.length === 0) {
    return { currentStreak: 0, bestStreak: 0, lastLoggedDate: null };
  }

  let currentStreak = 1;
  let bestStreak = 1;

  for (let i = 1; i < sortedDatesAsc.length; i++) {
    const gap = diffCalendarDays(sortedDatesAsc[i - 1], sortedDatesAsc[i]);
    currentStreak = gap === 1 ? currentStreak + 1 : 1;
    if (currentStreak > bestStreak) {
      bestStreak = currentStreak;
    }
  }

  return {
    currentStreak,
    bestStreak,
    lastLoggedDate: sortedDatesAsc[sortedDatesAsc.length - 1],
  };
}
