import { revalidateTag } from "next/cache";
import { mutate, query, toIso } from "./lms-db";
import {
  PARENT_DETAILS,
  PROFILES,
  PROGRAMS,
  STUDENT_DETAILS,
  TABLES,
} from "./lms-schema";
import { EMAIL_UNSUBSCRIBES, SCHOOL_COUNSELOR_OUTREACH as O } from "./supabase-schema";
import {
  assignOutreachLead,
  cleanCity,
  cleanCountry,
  cleanText,
  gradeLabel,
  isOutreachAssignee,
  isOutreachStatus,
  type OutreachAssignee,
  type OutreachStatus,
  type PocDetails,
  type PriorOutreach,
} from "./school-outreach-rules";
import type { EmailContent } from "../../supabase/functions/school-outreach/email";

// Data for the School Counselor Outreach tab (Partners section, admin only),
// from the RISE LMS database (Supabase). Server-only.
//
// A lead is one LMS program whose counselor is "Direct". A program exists only
// once a student has enrolled, so every program is a client and no status
// check is needed. Leads are read live, never copied:
//
//   programs                   counselor_id = 'PR1125' (Direct), school_name, created_at
//   profiles                   the student's full_name (programs.student_id)
//   student_details            country_of_residence, current_grade, school_name (fallback)
//   parent_details             city_of_residence, on the parent's profile (programs.parent_id)
//   school_counselor_outreach  the POC, assignee and sequence, once Send is clicked
//
// Send only queues the lead here. The emails are sent, and the status moved
// on, by the school-outreach Edge Function (supabase/functions/school-outreach).

/** The Counselor DB record whose Partner Name is "Direct". */
const DIRECT_COUNSELOR_ID = "PR1125";

const CACHE_TAG = "school-outreach";

export interface OutreachLead {
  /** The LMS program ID; also the leadId sent to Make. */
  id: string;
  studentName: string;
  country: string;
  city: string;
  grade: string;
  school: string;
  /** When the program was created in the LMS (ISO). Programs older than the LMS carry its migration date. */
  addedAt: string | null;
  /** Empty until Send is clicked. */
  pocName: string;
  pocDesignation: string;
  pocEmail: string;
  /** Worked out from the country; once sent, whoever it was sent as. */
  assignedTo: OutreachAssignee;
  status: OutreachStatus;
  /** When Send was clicked (ISO), or null if it has not been. */
  sentAt: string | null;
  /** The last email sent: 0 while queued, then 1 to 3. */
  step: number;
  /** When the next email is due (ISO), while one is. */
  nextSendAt: string | null;
  repliedAt: string | null;
  /** Why the last attempt failed or is waiting, if it did. */
  lastError: string | null;
}

interface LeadRow {
  id: string;
  student_name: unknown;
  country: unknown;
  city: unknown;
  grade: unknown;
  school: unknown;
  added_at: unknown;
  poc_name: unknown;
  poc_designation: unknown;
  poc_email: unknown;
  assigned_to: unknown;
  outreach_status: unknown;
  sent_at: unknown;
  step: unknown;
  next_send_at: unknown;
  replied_at: unknown;
  last_error: unknown;
  [key: string]: unknown;
}

const P = PROGRAMS;
const SD = STUDENT_DETAILS;

// Postgres "undefined_table" / "undefined_column": the outreach table, or the
// sequence columns, are not there yet (scripts/create-school-counselor-outreach.sql
// and scripts/school-outreach-sequence.sql are applied by hand).
const UNDEFINED_TABLE = "42P01";
const UNDEFINED_COLUMN = "42703";

function isMissingOutreachSchema(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const { code, message } = err as { code?: unknown; message?: unknown };
  if (code === UNDEFINED_TABLE) return String(message).includes(O.table);
  // Only the outreach table's columns are read through the "o." alias.
  return code === UNDEFINED_COLUMN && /\bo\./.test(String(message));
}

// Until the outreach table is set up, its columns read as null: every lead is
// Pending and unsent, and the tab still works.
const NO_OUTREACH_COLUMNS = `
      NULL AS poc_name, NULL AS poc_designation, NULL AS poc_email,
      NULL AS assigned_to, NULL AS outreach_status, NULL AS sent_at,
      NULL AS step, NULL AS next_send_at, NULL AS replied_at, NULL AS last_error`;

const OUTREACH_COLUMNS = `
      o.${O.pocName} AS poc_name,
      o.${O.pocDesignation} AS poc_designation,
      o.${O.pocEmail} AS poc_email,
      o.${O.assignedTo} AS assigned_to,
      o.${O.outreachStatus} AS outreach_status,
      o.${O.sentAt} AS sent_at,
      o.${O.step} AS step,
      o.${O.nextSendAt} AS next_send_at,
      o.${O.repliedAt} AS replied_at,
      o.${O.lastError} AS last_error`;

// A few student profiles have two student_details rows, so the lateral join
// takes one per profile (preferring a row with a country and school) rather
// than repeating the program. $1 is the Direct counselor ID; $2, when given,
// narrows the result to one program.
function leadsSql(oneProgram: boolean, withOutreach = true): string {
  return `
    SELECT
      p.${P.id} AS id,
      pr.${PROFILES.fullName} AS student_name,
      sd.${SD.countryOfResidence} AS country,
      pd.${PARENT_DETAILS.cityOfResidence} AS city,
      sd.${SD.currentGrade} AS grade,
      COALESCE(NULLIF(btrim(p.${P.schoolName}), ''), sd.${SD.schoolName}) AS school,
      p.${P.createdAt} AS added_at,${withOutreach ? OUTREACH_COLUMNS : NO_OUTREACH_COLUMNS}
    FROM ${TABLES.programs} p
    LEFT JOIN ${TABLES.profiles} pr ON pr.${PROFILES.id} = p.${P.studentId}
    LEFT JOIN LATERAL (
      SELECT ${SD.countryOfResidence}, ${SD.currentGrade}, ${SD.schoolName}
      FROM ${TABLES.studentDetails}
      WHERE ${SD.profileId} = p.${P.studentId}
      ORDER BY (${SD.countryOfResidence} IS NULL), (${SD.schoolName} IS NULL)
      LIMIT 1
    ) sd ON true
    LEFT JOIN ${TABLES.parentDetails} pd ON pd.${PARENT_DETAILS.profileId} = p.${P.parentId}
    ${withOutreach ? `LEFT JOIN ${O.table} o ON o.${O.programId} = p.${P.id}` : ""}
    WHERE p.${P.counselorId} = $1
    ${oneProgram ? `AND p.${P.id} = $2` : ""}
    ORDER BY p.${P.createdAt} DESC, pr.${PROFILES.fullName}
  `;
}

function toLead(row: LeadRow): OutreachLead {
  const country = cleanCountry(row.country);
  const sentAt = toIso(row.sent_at);
  return {
    id: String(row.id),
    studentName: cleanText(row.student_name) || "Unknown",
    country,
    city: cleanCity(row.city),
    grade: gradeLabel(row.grade),
    school: cleanText(row.school),
    addedAt: toIso(row.added_at),
    pocName: cleanText(row.poc_name),
    pocDesignation: cleanText(row.poc_designation),
    pocEmail: cleanText(row.poc_email),
    assignedTo: isOutreachAssignee(row.assigned_to) ? row.assigned_to : assignOutreachLead(country),
    status: isOutreachStatus(row.outreach_status) ? row.outreach_status : "Pending",
    sentAt,
    step: Number(row.step) || 0,
    nextSendAt: toIso(row.next_send_at),
    repliedAt: toIso(row.replied_at),
    lastError: cleanText(row.last_error) || null,
  };
}

/**
 * Every Direct lead, newest first, and whether sending is set up (the outreach
 * table and its sequence columns exist). Cached; Send and Stop refresh it.
 */
export async function getSchoolOutreachLeads(): Promise<{ leads: OutreachLead[]; ready: boolean }> {
  const params = [DIRECT_COUNSELOR_ID];
  try {
    return { leads: (await query<LeadRow>(CACHE_TAG, leadsSql(false), params)).map(toLead), ready: true };
  } catch (err) {
    if (!isMissingOutreachSchema(err)) throw err;
    const rows = await query<LeadRow>(CACHE_TAG, leadsSql(false, false), params);
    return { leads: rows.map(toLead), ready: false };
  }
}

/** Sending needs school_counselor_outreach and its sequence columns, created by hand. */
export class OutreachTableMissingError extends Error {
  constructor() {
    super(
      `${O.table} is not set up: apply scripts/create-school-counselor-outreach.sql, scripts/school-outreach-sequence.sql, then scripts/school-outreach-email-content.sql.`
    );
  }
}

/**
 * One Direct lead read fresh (uncached), or null if the program is not a
 * Direct lead. Throws OutreachTableMissingError until the table exists.
 */
export async function getSchoolOutreachLead(programId: string): Promise<OutreachLead | null> {
  try {
    const rows = await mutate<LeadRow>(leadsSql(true), [DIRECT_COUNSELOR_ID, programId]);
    return rows[0] ? toLead(rows[0]) : null;
  } catch (err) {
    if (isMissingOutreachSchema(err)) throw new OutreachTableMissingError();
    throw err;
  }
}

/** True when the address is on the Unsubscribe List. */
export async function isUnsubscribed(email: string): Promise<boolean> {
  const rows = await mutate(
    `SELECT 1 FROM ${EMAIL_UNSUBSCRIBES.table} WHERE lower(${EMAIL_UNSUBSCRIBES.email}) = lower($1) LIMIT 1`,
    [email]
  );
  return rows.length > 0;
}

/**
 * Earlier outreach to the same counselor email for other students, newest
 * first (case ignored). A school that sends several students in a short span
 * would otherwise have its counselor emailed once per student, so Send asks
 * the admin to confirm when this is not empty. Read fresh (uncached).
 */
export async function findPriorOutreach(pocEmail: string, programId: string): Promise<PriorOutreach[]> {
  const rows = await mutate<{ student_name: unknown; outreach_status: unknown; sent_at: unknown }>(
    `SELECT ${O.studentName} AS student_name, ${O.outreachStatus} AS outreach_status, ${O.sentAt} AS sent_at
     FROM ${O.table}
     WHERE lower(${O.pocEmail}) = lower($1) AND ${O.programId} <> $2
     ORDER BY ${O.sentAt} DESC NULLS LAST
     LIMIT 5`,
    [pocEmail, programId]
  );
  return rows.map((row) => ({
    studentName: cleanText(row.student_name),
    status: isOutreachStatus(row.outreach_status) ? row.outreach_status : "In Progress",
    sentAt: toIso(row.sent_at),
  }));
}

/**
 * Queues the email sequence for a lead: the Edge Function picks the row up
 * (step 0, due now) and sends Email 1. What the emails say about the student
 * is copied here so all three agree, along with the emails as the admin
 * approved them, which cannot be changed afterwards. Returns false if the lead was already
 * queued: the unique program_id guards against a double click or two people
 * sending at once.
 */
export async function queueOutreach(
  lead: OutreachLead,
  poc: PocDetails,
  content: EmailContent
): Promise<boolean> {
  const rows = await mutate(
    `INSERT INTO ${O.table} (
       ${O.programId}, ${O.pocName}, ${O.pocDesignation}, ${O.pocEmail}, ${O.assignedTo},
       ${O.studentName}, ${O.studentGrade}, ${O.schoolName}, ${O.emailContent},
       ${O.outreachStatus}, ${O.step}, ${O.nextCheckAt}
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'In Progress', 0, NULL)
     ON CONFLICT (${O.programId}) DO NOTHING
     RETURNING ${O.programId}`,
    [
      lead.id,
      poc.pocName,
      poc.pocDesignation,
      poc.pocEmail,
      lead.assignedTo,
      lead.studentName,
      lead.grade,
      lead.school,
      JSON.stringify(content),
    ]
  ).catch((err) => {
    // The column is added by hand (scripts/school-outreach-email-content.sql).
    if ((err as { code?: unknown })?.code === UNDEFINED_COLUMN) throw new OutreachTableMissingError();
    throw err;
  });
  return rows.length > 0;
}

/**
 * Deletes a queued row that the Edge Function never picked up (no thread, not
 * being worked on), so Send can be tried again. A row the function claimed is
 * left alone: Email 1 may have gone out. So is one the function marked Failed
 * because Gmail timed out mid-send (it clears processing_at when it saves).
 * Returns true if it was deleted.
 */
export async function releaseUnsentOutreach(programId: string): Promise<boolean> {
  const rows = await mutate(
    `DELETE FROM ${O.table}
     WHERE ${O.programId} = $1 AND ${O.threadId} IS NULL AND ${O.processingAt} IS NULL
       AND ${O.outreachStatus} = 'In Progress'
     RETURNING ${O.programId}`,
    [programId]
  );
  return rows.length > 0;
}

/**
 * Stops a running sequence: no further email is sent. Returns false if it was
 * not running (finished already, or never sent).
 */
export async function stopOutreach(programId: string): Promise<boolean> {
  const rows = await mutate(
    `UPDATE ${O.table}
     SET ${O.outreachStatus} = 'Stopped', ${O.statusUpdatedAt} = now(), ${O.nextCheckAt} = NULL
     WHERE ${O.programId} = $1 AND ${O.outreachStatus} = 'In Progress'
     RETURNING ${O.programId}`,
    [programId]
  );
  return rows.length > 0;
}

/** Makes the next page load read fresh data. */
export function refreshSchoolOutreach(): void {
  try {
    revalidateTag(CACHE_TAG, { expire: 0 });
  } catch (err) {
    // Reads self-heal within the cache window regardless.
    console.warn("[School outreach] revalidateTag failed:", err);
  }
}
