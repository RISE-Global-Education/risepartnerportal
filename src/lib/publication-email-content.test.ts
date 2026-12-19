import { describe, expect, it } from "vitest";
import { brochureForCountry, buildFollowUp, hasPlaceholder } from "./publication-email-content";

describe("brochureForCountry", () => {
  it("gives India and Pakistan their own link, however they are spelled", () => {
    for (const c of ["India", " india ", "INDIA", "Republic of India", "Pakistan", "pakistan", "P.K."]) {
      expect(brochureForCountry(c)).toBe("https://tinyurl.com/riseresearchscholar");
    }
  });
  it("gives every other country, and a missing one, the second link", () => {
    for (const c of ["United States", "UK", "UAE", "Canada", "", null, undefined, "Mumbai"]) {
      expect(brochureForCountry(c)).toBe("https://tinyurl.com/riseresearchprogram");
    }
  });
});

describe("mail 3", () => {
  const input = { sender: "Muskaan" as const, studentName: "A", counselorName: null, paperUrl: "https://p.org" };
  it("carries the brochure link of the student's country and no placeholder", () => {
    const india = buildFollowUp(3, { ...input, country: "India" }).body;
    const us = buildFollowUp(3, { ...input, country: "USA", sender: "Nicki" }).body;
    expect(india).toContain("riseresearchscholar");
    expect(us).toContain("riseresearchprogram");
    expect(hasPlaceholder(india)).toBe(false);
    expect(hasPlaceholder(us)).toBe(false);
  });
});
