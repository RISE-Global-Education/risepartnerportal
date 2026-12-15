// Scrolling and zooming for the dashboard's flow chart. Pure, so it can be tested.
// A view is the first and last day showing. Moves land on whole weeks or months
// when that is how the chart is grouped, so an edge point is never a part-week.

import { addDays, bucketEnd, bucketOf, bucketsBetween, granularityFor, type Granularity } from "./date-range";

export interface View {
  from: string;
  to: string;
}

export const MIN_VIEW_DAYS = 3;

export const dayCount = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;

const clamp = (n: number, min: number, max: number) => Math.min(Math.max(n, min), max);
const spanOf = (view: View) => dayCount(view.from, view.to);

export const viewGranularity = (view: View) => granularityFor(view.from, view.to);

/** Keeps a view inside the days there is data for. */
export function clampView(view: View, bounds: View): View {
  const from = view.from < bounds.from ? bounds.from : view.from > bounds.to ? bounds.to : view.from;
  const to = view.to > bounds.to ? bounds.to : view.to < from ? from : view.to;
  return { from, to };
}

/** `count` whole buckets starting at index `start`, kept inside the bounds. */
function bucketView(buckets: string[], start: number, count: number, granularity: Granularity, bounds: View): View {
  const size = clamp(count, 1, buckets.length);
  const first = clamp(start, 0, buckets.length - size);
  return clampView({ from: buckets[first], to: bucketEnd(buckets[first + size - 1], granularity) }, bounds);
}

/**
 * Scrolls by whole points: negative is back in time. `moved` is how far it
 * really went, which is less than asked at either end. The grouping is passed in
 * so it can't change halfway through a drag.
 */
export function panView(
  view: View,
  bounds: View,
  steps: number,
  granularity: Granularity = viewGranularity(view)
): { view: View; moved: number } {
  const buckets = bucketsBetween(bounds.from, bounds.to, granularity);
  const first = buckets.indexOf(bucketOf(view.from, granularity));
  const last = buckets.indexOf(bucketOf(view.to, granularity));
  const moved = clamp(steps, -first, buckets.length - 1 - last);
  if (moved === 0) return { view, moved: 0 };
  return { view: bucketView(buckets, first + moved, last - first + 1, granularity, bounds), moved };
}

/**
 * Zooms by a factor: below 1 is in, above 1 is out. The day at `anchor` (0 is the
 * left edge, 1 the right) stays where it is. Always changes the view by at least
 * one step unless it is already at the limit.
 */
export function zoomView(view: View, bounds: View, factor: number, anchor = 0.5): View {
  const span = spanOf(view);
  const total = spanOf(bounds);
  const zoomingIn = factor < 1;
  if (factor === 1 || (zoomingIn ? span <= MIN_VIEW_DAYS : span >= total)) return view;

  let size = clamp(Math.round(span * factor), Math.min(MIN_VIEW_DAYS, total), total);
  if (size === span) size += zoomingIn ? -1 : 1;
  if (size >= total) return bounds;

  const start = clamp(Math.round(dayCount(bounds.from, view.from) - 1 + anchor * (span - size)), 0, total - size);
  const days = { from: addDays(bounds.from, start), to: addDays(bounds.from, start + size - 1) };
  const granularity = viewGranularity(days);
  if (granularity === "day") return days;

  const buckets = bucketsBetween(bounds.from, bounds.to, granularity);
  const first = buckets.indexOf(bucketOf(days.from, granularity));
  let count = Math.max(1, Math.round(size / (granularity === "week" ? 7 : 30.44)));
  let next = bucketView(buckets, first, count, granularity, bounds);
  // Rounding to whole weeks or months can undo a small zoom; step until it doesn't.
  while (zoomingIn && spanOf(next) >= span && count > 1) {
    next = bucketView(buckets, first, --count, granularity, bounds);
  }
  while (!zoomingIn && spanOf(next) <= span && count < buckets.length) {
    next = bucketView(buckets, first, ++count, granularity, bounds);
  }
  return next;
}

/** Moves one edge to a day, for dragging an end of the overview strip. */
export function resizeView(view: View, bounds: View, edge: "from" | "to", day: string): View {
  const limit = Math.min(MIN_VIEW_DAYS, spanOf(bounds)) - 1;
  if (edge === "from") {
    const latest = addDays(view.to, -limit);
    const next = clampView({ from: day > latest ? latest : day, to: view.to }, bounds);
    return clampView({ from: bucketOf(next.from, viewGranularity(next)), to: next.to }, bounds);
  }
  const earliest = addDays(view.from, limit);
  const next = clampView({ from: view.from, to: day < earliest ? earliest : day }, bounds);
  return clampView({ from: next.from, to: bucketEnd(bucketOf(next.to, viewGranularity(next)), viewGranularity(next)) }, bounds);
}

/** Round axis numbers from 0 to just above the highest value. */
export function niceTicks(max: number): number[] {
  const rough = Math.max(max, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? 10 * power);
  const count = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: count + 1 }, (_, i) => Math.round(i * step));
}
