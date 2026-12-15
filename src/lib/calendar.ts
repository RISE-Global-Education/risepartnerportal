// Month layout for the dashboard's date picker. Days are YYYY-MM-DD strings, so no
// time zone can move a day. Weeks start on Monday, like the chart's weekly points.

import { addDays } from "./date-range";

/** The first day of the month a day falls in. */
export const monthStart = (day: string) => `${day.slice(0, 7)}-01`;

/** The first day of the month `n` months from the given one (negative is earlier). */
export function addMonths(month: string, n: number): string {
  const [year, mon] = month.split("-").map(Number);
  return new Date(Date.UTC(year, mon - 1 + n, 1)).toISOString().slice(0, 10);
}

/** Every day of a month, as whole Monday-to-Sunday weeks; the days of the months either side are included. */
export function monthGrid(month: string): string[][] {
  const first = monthStart(month);
  const last = addDays(addMonths(first, 1), -1);
  const weekday = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // Monday is 0
  const weeks: string[][] = [];
  for (let day = addDays(first, -weekday); day <= last; day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(day, i)));
  }
  return weeks;
}

export const monthLabel = (month: string) =>
  new Date(`${month}T00:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

/** The two days in order, whichever way round they were picked. */
export const orderedRange = (a: string, b: string): [string, string] => (a <= b ? [a, b] : [b, a]);
