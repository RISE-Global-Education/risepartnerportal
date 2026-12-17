import type { Student } from "./types";

export const CONSULTANT_ADMIN_KEYWORD = "admin";

/**
 * A partner uses the consultant flow once any of its students has a consultant
 * email. Its page then shows no students until an email (or "admin") is entered.
 */
export function requiresConsultantFilter(students: Student[]): boolean {
  return students.some((s) => !!s.consultantEmail);
}

/** Students the entered value unlocks. null means nothing entered yet. */
export function filterByConsultant(students: Student[], entered: string | undefined): Student[] | null {
  const value = (entered ?? "").trim().toLowerCase();
  if (!value) return null;
  if (value === CONSULTANT_ADMIN_KEYWORD) return students;
  return students.filter((s) => (s.consultantEmail ?? "") === value);
}
