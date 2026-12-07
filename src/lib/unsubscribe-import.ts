// Pure helpers for bulk-importing the no-send list: CSV parsing, header
// matching and per-row validation. No server or browser imports, so the same
// validation runs in the upload preview and again in the API route.

import { RISE_POC_OPTIONS } from "./rise-pocs";

export const MAX_IMPORT_ROWS = 5000;
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const TEMPLATE_HEADERS = ["Email", "Name", "Company Name", "Country", "Primary POC"];

export interface UnsubscribeRecord {
  email: string;
  name: string | null;
  companyName: string | null;
  country: string | null;
  risePoc: string[];
}

export interface RowResult {
  /** 1-based spreadsheet row number (the header is row 1). */
  row: number;
  record?: UnsubscribeRecord;
  error?: string;
}

const clean = (v: unknown) => (v == null ? "" : String(v).trim());
const opt = (v: unknown) => clean(v) || null;

/** Resolves "yash; arth" to canonical POC names, or reports the first problem. */
export function parsePocs(raw: unknown): { pocs: string[]; error?: string } {
  const text = clean(raw);
  if (!text) return { pocs: [], error: "Primary POC is required" };
  const pocs: string[] = [];
  for (const part of text.split(/[;,/]/).map((p) => p.trim()).filter(Boolean)) {
    const match = RISE_POC_OPTIONS.find((o) => o.toLowerCase() === part.toLowerCase());
    if (!match) {
      return { pocs: [], error: `Unknown Primary POC "${part}" (use: ${RISE_POC_OPTIONS.join(", ")})` };
    }
    if (!pocs.includes(match)) pocs.push(match);
  }
  return pocs.length ? { pocs } : { pocs, error: "Primary POC is required" };
}

/** Validates one record. Shared by the upload preview and the API route. */
export function validateRecord(raw: {
  email?: unknown;
  name?: unknown;
  companyName?: unknown;
  country?: unknown;
  risePoc?: unknown;
}): { record?: UnsubscribeRecord; error?: string } {
  const email = clean(raw.email).toLowerCase();
  if (!email) return { error: "Email is required" };
  if (!EMAIL_RE.test(email)) return { error: `Invalid email "${email}"` };
  const { pocs, error } = parsePocs(Array.isArray(raw.risePoc) ? raw.risePoc.join(";") : raw.risePoc);
  if (error) return { error };
  return {
    record: {
      email,
      name: opt(raw.name),
      companyName: opt(raw.companyName),
      country: opt(raw.country),
      risePoc: pocs,
    },
  };
}

/** Minimal RFC 4180 CSV parser: quoted fields, escaped quotes, CRLF, BOM. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const normHeader = (h: unknown) => clean(h).toLowerCase().replace(/[^a-z0-9]/g, "");
const HEADER_ALIASES: Record<keyof UnsubscribeRecord, string[]> = {
  email: ["email", "emailaddress"],
  name: ["name", "fullname"],
  companyName: ["companyname", "company", "organization", "organisation"],
  country: ["country"],
  risePoc: ["primarypoc", "poc", "pocrise", "risepoc"],
};

/**
 * Turns a parsed sheet (header row first) into per-row results. A missing
 * Email or Primary POC *column* rejects the whole file; a missing value in a
 * row rejects just that row.
 */
export function rowsToResults(grid: unknown[][]): {
  results?: RowResult[];
  fileError?: string;
  /** Header cells that matched no known column, so their data is not imported. */
  ignoredColumns?: string[];
} {
  if (grid.length === 0) return { fileError: "The file is empty" };
  const headers = grid[0].map(normHeader);
  const col = {} as Record<keyof UnsubscribeRecord, number>;
  for (const key of Object.keys(HEADER_ALIASES) as (keyof UnsubscribeRecord)[]) {
    col[key] = headers.findIndex((h) => HEADER_ALIASES[key].includes(h));
  }
  const found = grid[0].map(clean).filter(Boolean);
  const foundText = found.length ? ` Columns found: ${found.join(", ")}.` : "";
  if (col.email < 0) return { fileError: `The file needs an "Email" column.${foundText}` };
  if (col.risePoc < 0) {
    return { fileError: `The file needs a "Primary POC" column.${foundText}` };
  }
  const used = new Set(Object.values(col));
  const width = Math.max(...grid.map((r) => r.length));
  const ignoredColumns: string[] = [];
  for (let i = 0; i < width; i++) {
    if (used.has(i)) continue;
    const header = clean(grid[0][i]);
    if (header) ignoredColumns.push(header);
    // A column with data but no header would otherwise vanish without a trace.
    else if (grid.slice(1).some((r) => clean(r[i]))) ignoredColumns.push(`(column ${i + 1}, no header)`);
  }

  const cell = (r: unknown[], key: keyof UnsubscribeRecord) => (col[key] >= 0 ? r[col[key]] : undefined);
  const results: RowResult[] = [];
  grid.slice(1).forEach((r, i) => {
    if (r.every((v) => !clean(v))) return; // blank line
    const v = validateRecord({
      email: cell(r, "email"),
      name: cell(r, "name"),
      companyName: cell(r, "companyName"),
      country: cell(r, "country"),
      risePoc: cell(r, "risePoc"),
    });
    results.push({ row: i + 2, ...v });
  });
  if (results.length === 0) return { fileError: "The file has a header but no rows" };
  if (results.length > MAX_IMPORT_ROWS) {
    return { fileError: `Too many rows (${results.length}). The limit is ${MAX_IMPORT_ROWS} per upload` };
  }
  return { results, ignoredColumns };
}
