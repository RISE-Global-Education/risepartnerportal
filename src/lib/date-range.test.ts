import { describe, expect, it } from "vitest";
import { bucketEnd, bucketsBetween, granularityFor, istDay, rangeKeyFromParams, rangeLabel, resolveRange } from "./date-range";

// 00:30 IST on Dec 15, still Dec 14 in UTC.
const NOW = Date.parse("2026-12-14T19:00:00Z");

describe("rangeKeyFromParams", () => {
  it("uses presets, and falls back to 30 days", () => {
    expect(rangeKeyFromParams({ period: "90d" }, NOW)).toBe("90d");
    expect(rangeKeyFromParams({ period: "all" }, NOW)).toBe("all");
    expect(rangeKeyFromParams({}, NOW)).toBe("30d");
    expect(rangeKeyFromParams({ period: "toString" }, NOW)).toBe("30d");
  });
  it("reads a custom range, a single day and a reversed range", () => {
    expect(rangeKeyFromParams({ from: "2026-12-01", to: "2026-12-05" }, NOW)).toBe("2026-12-01..2026-12-05");
    expect(rangeKeyFromParams({ from: "2026-12-01" }, NOW)).toBe("2026-12-01..2026-12-01");
    expect(rangeKeyFromParams({ from: "2026-12-05", to: "2026-12-01" }, NOW)).toBe("2026-12-01..2026-12-05");
  });
  it("caps at today in India and rejects dates that don't exist", () => {
    expect(rangeKeyFromParams({ from: "2026-12-10", to: "2027-01-05" }, NOW)).toBe("2026-12-10..2026-12-15");
    expect(rangeKeyFromParams({ from: "2026-02-31" }, NOW)).toBe("30d");
  });
});

describe("resolveRange", () => {
  it("covers whole IST days, end exclusive, with an equal period before", () => {
    const r = resolveRange("2026-12-01..2026-12-02", NOW);
    expect(new Date(r.startMs!).toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(new Date(r.endMs).toISOString()).toBe("2026-12-02T18:30:00.000Z");
    expect(istDay(r.prevStartMs!)).toBe("2026-11-29");
  });
  it("starts the 7 day preset 7 days before today", () => {
    expect(resolveRange("7d", NOW)).toMatchObject({ from: "2026-12-08", to: "2026-12-15" });
  });
  it("leaves all time open at the start", () => {
    expect(resolveRange("all", NOW)).toMatchObject({ from: null, startMs: null, prevStartMs: null });
  });
});

describe("buckets", () => {
  it("fills every day, week and month", () => {
    expect(bucketsBetween("2026-11-29", "2026-12-01", "day")).toEqual(["2026-11-29", "2026-11-30", "2026-12-01"]);
    expect(bucketsBetween("2026-12-06", "2026-12-14", "week")).toEqual(["2026-11-30", "2026-12-07", "2026-12-14"]);
    expect(bucketsBetween("2026-11-20", "2027-01-02", "month")).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
  });
  it("picks days, weeks or months by length", () => {
    expect(granularityFor("2026-11-15", "2026-12-15")).toBe("day");
    expect(granularityFor("2026-09-16", "2026-12-15")).toBe("week");
    expect(granularityFor("2025-12-15", "2026-12-15")).toBe("month");
  });
});

it("finds where a bucket ends", () => {
  expect(bucketEnd("2026-12-07", "day")).toBe("2026-12-07");
  expect(bucketEnd("2026-12-07", "week")).toBe("2026-12-13");
  expect(bucketEnd("2026-02-01", "month")).toBe("2026-02-28");
  expect(bucketEnd("2026-12-01", "month")).toBe("2026-12-31");
});

it("labels ranges", () => {
  expect(rangeLabel("2026-12-07", "2026-12-14")).toBe("Dec 7 – Dec 14, 2026");
  expect(rangeLabel("2026-12-07", "2026-12-07")).toBe("Dec 7, 2026");
  expect(rangeLabel("2025-12-30", "2026-01-02")).toBe("Dec 30, 2025 – Jan 2, 2026");
});
