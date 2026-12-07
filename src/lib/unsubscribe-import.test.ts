import { describe, expect, it } from "vitest";
import { parseCsv, parsePocs, rowsToResults, validateRecord } from "./unsubscribe-import";

describe("parseCsv", () => {
  it("handles quotes, escaped quotes, commas, CRLF and a BOM", () => {
    const csv = '﻿Email,Name\r\na@x.com,"Doe, ""J"""\r\nb@x.com,Bob\r\n';
    expect(parseCsv(csv)).toEqual([
      ["Email", "Name"],
      ["a@x.com", 'Doe, "J"'],
      ["b@x.com", "Bob"],
    ]);
  });
});

describe("parsePocs", () => {
  it("matches case-insensitively to canonical names and dedupes", () => {
    expect(parsePocs("yash; ARTH, Yash").pocs).toEqual(["Yash", "Arth"]);
  });
  it("rejects empty and unknown POCs", () => {
    expect(parsePocs("").error).toMatch(/required/);
    expect(parsePocs("Yash; Nobody").error).toMatch(/Unknown/);
  });
});

describe("validateRecord", () => {
  it("lowercases the email and nulls blank optionals", () => {
    const { record } = validateRecord({ email: " A@X.com ", name: " ", risePoc: "Yash" });
    expect(record).toEqual({ email: "a@x.com", name: null, companyName: null, country: null, risePoc: ["Yash"] });
  });
  it("rejects a bad email", () => {
    expect(validateRecord({ email: "nope", risePoc: "Yash" }).error).toMatch(/Invalid email/);
  });
});

describe("rowsToResults", () => {
  it("rejects the whole file when the Primary POC column is missing", () => {
    expect(rowsToResults([["Email"], ["a@x.com"]]).fileError).toMatch(/Primary POC/);
  });
  it("rejects only rows that lack a POC, with the spreadsheet row number", () => {
    const { results } = rowsToResults([
      ["email", "Primary POC"],
      ["a@x.com", "Yash"],
      ["b@x.com", ""],
      ["", ""],
    ]);
    expect(results).toHaveLength(2);
    expect(results![0].record?.email).toBe("a@x.com");
    expect(results![1]).toMatchObject({ row: 3, error: "Primary POC is required" });
  });
});

describe("rowsToResults ignored columns", () => {
  it("reports unrecognised headers such as country1, and lists found columns on file errors", () => {
    const ok = rowsToResults([["Email", "Primary POC", "country1"], ["a@x.com", "Yash", "USA"]]);
    expect(ok.ignoredColumns).toEqual(["country1"]);
    expect(ok.results![0].record?.country).toBeNull();
    expect(rowsToResults([["Mail", "Owner"], ["a", "b"]]).fileError).toMatch(/Columns found: Mail, Owner/);
  });
});

describe("rowsToResults headerless columns", () => {
  it("flags a column that has data but no header", () => {
    const r = rowsToResults([["Email", "Primary POC", ""], ["a@x.com", "Yash", "USA"]]);
    expect(r.ignoredColumns).toEqual(["(column 3, no header)"]);
  });
  it("does not flag an entirely empty headerless column", () => {
    expect(rowsToResults([["Email", "Primary POC", ""], ["a@x.com", "Yash", ""]]).ignoredColumns).toEqual([]);
  });
});
