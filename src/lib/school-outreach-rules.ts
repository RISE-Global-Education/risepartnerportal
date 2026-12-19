// Pure rules for the School Counselor Outreach tab: who a lead is assigned to,
// what the school counselor (POC) fields must hold before Send, and the
// outreach statuses. The emails themselves are sent by the Edge Function in
// supabase/functions/school-outreach.
// No database or network access, so all of it is unit tested.

export const OUTREACH_ASSIGNEES = ["Nicki", "Muskaan"] as const;
export type OutreachAssignee = (typeof OUTREACH_ASSIGNEES)[number];

/**
 * Pending: not sent (no row). In Progress: the sequence is running. Replied,
 * Bounced, Completed (no reply 14 days after Email 3) and Failed are set by the
 * Edge Function; Stopped by the admin. The same list is in the table's CHECK
 * (scripts/school-outreach-sequence.sql).
 */
export const OUTREACH_STATUSES = [
  "Pending",
  "In Progress",
  "Replied",
  "Completed",
  "Bounced",
  "Failed",
  "Stopped",
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

/** The sequence has this many emails. */
export const OUTREACH_EMAIL_COUNT = 3;

/** Text with whitespace runs collapsed and trimmed; "" for anything that is not a string. */
export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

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
export function cleanCountry(raw: unknown): string {
  return cleanText(raw);
}

// The longest real city in the data is "Monroe Township, New Jersey" (27).
const CITY_MAX_LENGTH = 60;

/**
 * The parent's city, or "" when the field holds something else. Parents type
 * it freely, and some entries are an email address or a pasted note hundreds
 * of characters long. Those would stretch the table, so they read as blank.
 */
export function cleanCity(raw: unknown): string {
  const city = cleanText(raw);
  if (city.length > CITY_MAX_LENGTH || city.includes("@")) return "";
  return city;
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

// --------------------------------------------------------------- POC fields

export const POC_MAX_LENGTH = { name: 200, designation: 200, email: 254 } as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PocDetails {
  pocName: string;
  pocDesignation: string;
  pocEmail: string;
}

/** Trims the three POC fields, or says what is wrong with them. */
export function parsePocDetails(
  raw: Record<string, unknown>
): { ok: true; value: PocDetails } | { ok: false; error: string } {
  const value: PocDetails = {
    pocName: cleanText(raw.pocName),
    pocDesignation: cleanText(raw.pocDesignation),
    pocEmail: cleanText(raw.pocEmail).toLowerCase(),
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

/**
 * The LMS spells a school year several ways ("Grade 11", "11th Grade", "11th",
 * "11"); all of them read "Grade 11". Anything else ("Gap Year", "JC1",
 * "Year 3") is kept as typed.
 */
export function gradeLabel(raw: unknown): string {
  const value = cleanText(raw);
  const match = /^(?:grade\s*)?(\d{1,2})(?:st|nd|rd|th)?(?:\s*grade)?$/i.exec(value);
  return match ? `Grade ${match[1]}` : value;
}

/** An earlier outreach to the same counselor email, for another student. */
export interface PriorOutreach {
  studentName: string;
  status: OutreachStatus;
  /** When Send was clicked (ISO), or null if unknown. */
  sentAt: string | null;
}

/** "26 Nov 2026" in IST, or "" for a missing or bad date. */
function shortDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** One line per earlier outreach: "Riya Shah · Replied · 3 Dec 2026". */
export function priorOutreachLines(prior: PriorOutreach[]): string[] {
  return prior.map((p) =>
    [p.studentName || "Another student", p.status, shortDate(p.sentAt)].filter(Boolean).join(" · ")
  );
}
