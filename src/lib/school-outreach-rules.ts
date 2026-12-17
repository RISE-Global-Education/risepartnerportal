// Pure rules for the School Counselor Outreach tab: who a lead is assigned to,
// what the school counselor (POC) fields must hold before Send, how the
// outreach status may move, and what is sent to the Make webhook.
// No database or network access, so all of it is unit tested.

export const OUTREACH_ASSIGNEES = ["Nicki", "Muskaan"] as const;
export type OutreachAssignee = (typeof OUTREACH_ASSIGNEES)[number];

/** In order: outreach only ever moves forward through these. */
export const OUTREACH_STATUSES = ["Pending", "In Progress", "Completed"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

// ---------------------------------------------------------------- assignment

// Spellings of the three countries Nicki covers. The LMS country is usually
// the full name, but it is free text in places, so common variants count too.
const NICKI_COUNTRIES = new Set([
  "united states",
  "united states of america",
  "usa",
  "us",
  "u.s.",
  "u.s.a.",
  "america",
  "united kingdom",
  "uk",
  "u.k.",
  "great britain",
  "britain",
  "england",
  "scotland",
  "wales",
  "northern ireland",
  "canada",
]);

/** Trims stray whitespace (some stored values end in a tab, e.g. "Qatar\t"). */
export function cleanCountry(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

/**
 * US, UK and Canada go to Nicki; every other country, including a missing
 * one, goes to Muskaan ("all other countries").
 */
export function assignOutreachLead(country: string | null | undefined): OutreachAssignee {
  return NICKI_COUNTRIES.has(cleanCountry(country).toLowerCase()) ? "Nicki" : "Muskaan";
}

export function isOutreachAssignee(value: unknown): value is OutreachAssignee {
  return OUTREACH_ASSIGNEES.includes(value as OutreachAssignee);
}

// -------------------------------------------------------------------- status

export function isOutreachStatus(value: unknown): value is OutreachStatus {
  return OUTREACH_STATUSES.includes(value as OutreachStatus);
}

/**
 * The statuses a lead may be in for `target` to be applied: the same status
 * (a repeated callback is harmless) or any earlier one. Status never moves
 * backwards, so a late "In Progress" cannot undo "Completed".
 */
export function statusesThatMayMoveTo(target: OutreachStatus): OutreachStatus[] {
  return OUTREACH_STATUSES.slice(0, OUTREACH_STATUSES.indexOf(target) + 1);
}

// --------------------------------------------------------------- POC fields

export const POC_MAX_LENGTH = { name: 200, designation: 200, email: 254 } as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PocDetails {
  pocName: string;
  pocDesignation: string;
  pocEmail: string;
}

const collapse = (value: unknown): string =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";

/** Trims the three POC fields, or says what is wrong with them. */
export function parsePocDetails(
  raw: Record<string, unknown>
): { ok: true; value: PocDetails } | { ok: false; error: string } {
  const value: PocDetails = {
    pocName: collapse(raw.pocName),
    pocDesignation: collapse(raw.pocDesignation),
    pocEmail: collapse(raw.pocEmail).toLowerCase(),
  };
  const error = pocProblem(value);
  return error ? { ok: false, error } : { ok: true, value };
}

function pocProblem(poc: PocDetails): string | null {
  const missing = [
    !poc.pocName.trim() && "name",
    !poc.pocDesignation.trim() && "designation",
    !poc.pocEmail.trim() && "email",
  ].filter(Boolean);
  if (missing.length) return `Add the school counselor's ${missing.join(", ")} first.`;
  if (
    poc.pocName.length > POC_MAX_LENGTH.name ||
    poc.pocDesignation.length > POC_MAX_LENGTH.designation ||
    poc.pocEmail.length > POC_MAX_LENGTH.email
  ) {
    return "One of the school counselor's details is too long.";
  }
  if (!EMAIL_RE.test(poc.pocEmail.trim())) return "The school counselor's email is not valid.";
  return null;
}

/**
 * Why Send is unavailable for a lead, or null when it can be clicked: not
 * already sent, and all three POC fields filled in with a valid email.
 */
export function sendBlockReason(lead: PocDetails & { sent: boolean }): string | null {
  if (lead.sent) return "Already sent.";
  return pocProblem(lead);
}

// ------------------------------------------------------------------ display

/** "Grade 11" → "11"; anything else ("Gap Year", "JC1") is shown as is. */
export function shortGrade(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  const match = /^grade\s+(\d+)$/i.exec(value);
  return match ? match[1] : value;
}

// ------------------------------------------------------------------ webhook

/** The body posted to the Make webhook that runs the email sequence. Field names are agreed with Make. */
export interface OutreachWebhookPayload {
  leadId: string;
  studentName: string;
  school: string;
  grade: string;
  country: string;
  city: string;
  pocName: string;
  pocDesignation: string;
  pocEmail: string;
  assignee: OutreachAssignee;
  callbackUrl: string;
}

export function buildWebhookPayload(
  lead: {
    id: string;
    studentName: string;
    school: string;
    grade: string;
    country: string;
    city: string;
    assignedTo: OutreachAssignee;
  },
  poc: PocDetails,
  callbackUrl: string
): OutreachWebhookPayload {
  return {
    leadId: lead.id,
    studentName: lead.studentName,
    school: lead.school,
    grade: lead.grade,
    country: lead.country,
    city: lead.city,
    pocName: poc.pocName,
    pocDesignation: poc.pocDesignation,
    pocEmail: poc.pocEmail,
    assignee: lead.assignedTo,
    callbackUrl,
  };
}
