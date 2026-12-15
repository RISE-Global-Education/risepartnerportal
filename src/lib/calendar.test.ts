import { describe, expect, it } from "vitest";
import { addMonths, monthGrid, monthLabel, monthStart, orderedRange } from "./calendar";

describe("addMonths", () => {
  it("moves across year ends", () => {
    expect(addMonths("2026-12-01", 1)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
    expect(addMonths("2026-12-01", -13)).toBe("2025-11-01");
  });
});

describe("monthGrid", () => {
  it("lays December 2026 out in Monday weeks", () => {
    const weeks = monthGrid("2026-12-15");
    expect(weeks[0]).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
    expect(weeks).toHaveLength(5);
    expect(weeks[4][3]).toBe("2026-12-31");
  });
  it("adds a sixth week when the month needs one", () => {
    // August 2026 starts on a Saturday and has 31 days.
    expect(monthGrid("2026-08-01")).toHaveLength(6);
  });
  it("keeps a February that fits exactly to four weeks", () => {
    // February 2027 starts on a Monday and has 28 days.
    expect(monthGrid("2027-02-01")).toHaveLength(4);
  });
  it("always has seven days a week with no gaps", () => {
    for (const month of ["2025-05-01", "2026-02-01", "2026-10-01", "2028-02-01"]) {
      const days = monthGrid(month).flat();
      expect(days.length % 7).toBe(0);
      days.slice(1).forEach((d, i) => expect(Date.parse(d) - Date.parse(days[i])).toBe(86_400_000));
    }
  });
});

it("names and orders", () => {
  expect(monthLabel("2026-12-01")).toBe("December 2026");
  expect(monthStart("2026-12-15")).toBe("2026-12-01");
  expect(orderedRange("2026-12-10", "2026-12-02")).toEqual(["2026-12-02", "2026-12-10"]);
});
