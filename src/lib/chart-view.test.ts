import { describe, expect, it } from "vitest";
import { dayCount, niceTicks, panView, resizeView, viewGranularity, zoomView, type View } from "./chart-view";

const bounds: View = { from: "2025-05-10", to: "2026-12-15" }; // ends on a Tuesday
const month: View = { from: "2026-11-15", to: "2026-12-15" };
const span = (v: View) => dayCount(v.from, v.to);

describe("panView", () => {
  it("scrolls by days and keeps the length", () => {
    expect(panView(month, bounds, -5)).toEqual({ view: { from: "2026-11-10", to: "2026-12-10" }, moved: -5 });
  });
  it("stops at both ends", () => {
    expect(panView(month, bounds, 3)).toEqual({ view: month, moved: 0 });
    expect(panView({ from: "2025-05-12", to: "2025-05-20" }, bounds, -10)).toEqual({
      view: { from: "2025-05-10", to: "2025-05-18" },
      moved: -2,
    });
  });
  it("lands on whole weeks in a weekly view", () => {
    const { view } = panView({ from: "2026-09-16", to: "2026-12-15" }, bounds, -1);
    expect(view).toEqual({ from: "2026-09-07", to: "2026-12-13" });
  });
});

describe("zoomView", () => {
  it("keeps the day under the cursor in place", () => {
    expect(zoomView(month, bounds, 0.5, 0).from).toBe(month.from);
    expect(zoomView(month, bounds, 0.5, 1).to).toBe(month.to);
  });
  it.each([0, 0.3, 0.5, 1])("always reaches both limits, at anchor %s", (anchor) => {
    let view = month;
    for (let i = 0; i < 60 && span(view) < span(bounds); i++) {
      const next = zoomView(view, bounds, 1.15, anchor);
      expect(span(next)).toBeGreaterThan(span(view));
      view = next;
    }
    expect(view).toEqual(bounds);
    for (let i = 0; i < 90 && span(view) > 3; i++) {
      const next = zoomView(view, bounds, 0.87, anchor);
      expect(span(next)).toBeLessThan(span(view));
      view = next;
    }
    expect(span(view)).toBe(3);
  });
});

it("resizes one edge, never below the minimum", () => {
  expect(resizeView(month, bounds, "from", "2026-12-01")).toEqual({ from: "2026-12-01", to: "2026-12-15" });
  expect(resizeView(month, bounds, "from", "2026-12-30")).toEqual({ from: "2026-12-13", to: "2026-12-15" });
  const wide = resizeView(month, bounds, "from", "2026-10-07");
  expect(wide.from).toBe("2026-10-05"); // the Monday
  expect(viewGranularity(wide)).toBe("week");
  expect(resizeView({ from: "2026-06-01", to: "2026-06-30" }, bounds, "to", "2026-08-05").to).toBe("2026-08-09"); // the Sunday
});

it("picks round axis numbers", () => {
  expect(niceTicks(0)).toEqual([0, 1]);
  expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
  expect(niceTicks(138)).toEqual([0, 50, 100, 150]);
  expect(niceTicks(662)).toEqual([0, 200, 400, 600, 800]);
});
