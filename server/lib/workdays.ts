import { addDays, weekday } from "./dates.js";

/** Days a daily site report is expected: Monday to Saturday (PROPOSED, A-30). 0 = Sunday. */
export const SITE_WORKING_DAYS = [1, 2, 3, 4, 5, 6];

/** The most recent working day before `today`: the day whose site report should exist by now. */
export function lastWorkday(today: string) {
  let d = addDays(today, -1);
  while (!SITE_WORKING_DAYS.includes(weekday(d))) d = addDays(d, -1);
  return d;
}

/** Working days strictly after `from`, up to and including `to`. */
export function workdaysBetween(from: string, to: string) {
  let n = 0;
  for (let d = addDays(from, 1); d <= to; d = addDays(d, 1)) if (SITE_WORKING_DAYS.includes(weekday(d))) n++;
  return n;
}

/** The date `n` working days after `from` (n = 0 returns the next working day on or after `from`). */
export function addWorkdays(from: string, n: number) {
  let d = from;
  while (!SITE_WORKING_DAYS.includes(weekday(d))) d = addDays(d, 1);
  for (let i = 0; i < n; ) { d = addDays(d, 1); if (SITE_WORKING_DAYS.includes(weekday(d))) i++; }
  return d;
}
