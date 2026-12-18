import { describe, expect, it } from "vitest";
import { pageCount, pageWindow } from "./pagination";

describe("pageCount", () => {
  it("rounds up and never returns 0", () => {
    expect(pageCount(425, 50)).toBe(9);
    expect(pageCount(50, 50)).toBe(1);
    expect(pageCount(0, 50)).toBe(1);
  });
});

describe("pageWindow", () => {
  it("shows every page when there are few", () => {
    expect(pageWindow(2, 3)).toEqual([1, 2, 3]);
  });

  it("keeps the first, last and neighbours, with gaps between", () => {
    expect(pageWindow(5, 9)).toEqual([1, null, 4, 5, 6, null, 9]);
    expect(pageWindow(1, 9)).toEqual([1, 2, null, 9]);
  });
});
