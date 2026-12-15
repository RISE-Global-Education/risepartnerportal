// Dashboard date ranges. Pure (no Airtable, no Next), so both the server and the
// date picker can use it. Every date here is an India (IST) calendar day.

const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30
// 30d is the default. The others have no button any more, but old links still work.
const PRESET_DAYS: Record<string, number> = { "7d": 7, "30d": 30, "90d": 90 };
const DEFAULT_PRESET = "30d";

export type Granularity = "day" | "week" | "month";

export interface DateRange {
  /** "7d" | "30d" | "90d" | "all" | "YYYY-MM-DD..YYYY-MM-DD". Also the cache key. */
  key: string;
  /** First day included; null for all time. */
  from: string | null;
  /** Last day included. */
  to: string;
  /** Same bounds as instants: start inclusive, end exclusive. */
  startMs: number | null;
  endMs: number;
  /** Start of the comparison period, which ends where this range starts. */
  prevStartMs: number | null;
}

/** IST calendar day of an instant, as YYYY-MM-DD. */
export function istDay(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function dayStartMs(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) - IST_OFFSET_MS;
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
}

function isDay(value: string | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  // The round trip rejects days that don't exist, such as 2026-02-31.
  return !isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

/**
 * Turns the page's URL parameters into a range key. A custom range wins over a
 * preset; one date on its own means that single day; anything invalid falls back
 * to the default preset.
 */
export function rangeKeyFromParams(
  params: { period?: string; from?: string; to?: string },
  now = Date.now()
): string {
  const today = istDay(now);
  let from = isDay(params.from) ? params.from : isDay(params.to) ? params.to : null;
  let to = isDay(params.to) ? params.to : from;
  if (from && to) {
    if (from > to) [from, to] = [to, from];
    if (to > today) to = today;
    if (from > today) from = today;
    return `${from}..${to}`;
  }
  const period = params.period ?? "";
  return period === "all" || Object.hasOwn(PRESET_DAYS, period) ? period : DEFAULT_PRESET;
}

export function resolveRange(key: string, now = Date.now()): DateRange {
  const today = istDay(now);

  if (key.includes("..")) {
    const [from, to] = key.split("..");
    const startMs = dayStartMs(from);
    const endMs = dayStartMs(addDays(to, 1));
    return { key, from, to, startMs, endMs, prevStartMs: startMs - (endMs - startMs) };
  }

  const endMs = dayStartMs(addDays(today, 1));
  const days = PRESET_DAYS[key];
  if (!days) return { key, from: null, to: today, startMs: null, endMs, prevStartMs: null };

  // "7d" is the last 7 full days plus today so far.
  const from = addDays(today, -days);
  const startMs = dayStartMs(from);
  return { key, from, to: today, startMs, endMs, prevStartMs: startMs - days * DAY_MS };
}

/** Bars per chart stay readable: days up to a month, then weeks, then months. */
export function granularityFor(from: string, to: string): Granularity {
  const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
  if (days <= 31) return "day";
  return days <= 190 ? "week" : "month";
}

/** The bucket a day falls in, named by its first day (weeks start on Monday). */
export function bucketOf(day: string, granularity: Granularity): string {
  if (granularity === "day") return day;
  if (granularity === "month") return `${day.slice(0, 7)}-01`;
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

/** The last day a bucket covers, e.g. the Sunday that ends a week. */
export function bucketEnd(bucket: string, granularity: Granularity): string {
  if (granularity === "day") return bucket;
  if (granularity === "week") return addDays(bucket, 6);
  const d = new Date(`${bucket}T00:00:00Z`);
  return addDays(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)).toISOString().slice(0, 10), -1);
}

/** Every bucket from one day to another, so a quiet day shows as 0, not a gap. */
export function bucketsBetween(from: string, to: string, granularity: Granularity): string[] {
  const buckets: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const bucket = bucketOf(day, granularity);
    if (buckets[buckets.length - 1] !== bucket) buckets.push(bucket);
  }
  return buckets;
}

const format = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...options });

/** Short axis label: "Dec 7", or "Dec 2026" for a month. */
export function bucketLabel(bucket: string, granularity: Granularity): string {
  return granularity === "month"
    ? format(bucket, { month: "short", year: "numeric" })
    : format(bucket, { month: "short", day: "numeric" });
}

/** Full label for tooltips and tables. */
export function bucketFullLabel(bucket: string, granularity: Granularity): string {
  if (granularity === "month") return format(bucket, { month: "long", year: "numeric" });
  if (granularity === "week") return `Week of ${format(bucket, { month: "short", day: "numeric", year: "numeric" })}`;
  return format(bucket, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}

/** "Dec 7 – Dec 14, 2026", or one date for a single day. */
export function rangeLabel(from: string, to: string): string {
  const end = format(to, { month: "short", day: "numeric", year: "numeric" });
  if (from === to) return end;
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  return `${format(from, { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) })} – ${end}`;
}
