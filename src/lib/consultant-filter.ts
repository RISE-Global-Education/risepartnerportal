import type { Student } from "./types";

// Partners whose students are split between several consultants. Their page
// shows no students until a consultant email (or "admin") is entered.
// Matched on the slug generated from the company name.
const CONSULTANT_FILTER_SLUGS = new Set(["prep-zone-singapore"]);

export const CONSULTANT_ADMIN_KEYWORD = "admin";

export function requiresConsultantFilter(slug: string): boolean {
  return CONSULTANT_FILTER_SLUGS.has(slug.toLowerCase());
}

/** Students the entered value unlocks. null means nothing entered yet. */
export function filterByConsultant(students: Student[], entered: string | undefined): Student[] | null {
  const value = (entered ?? "").trim().toLowerCase();
  if (!value) return null;
  if (value === CONSULTANT_ADMIN_KEYWORD) return students;
  return students.filter((s) => (s.consultantEmail ?? "") === value);
}
