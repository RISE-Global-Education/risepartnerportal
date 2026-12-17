import { revalidateTag } from "next/cache";
import { mutate, query, toIso, toStr } from "./lms-db";
import {
  PARENT_DETAILS,
  PROFILES,
  PROGRAMS,
  STUDENT_DETAILS,
  TABLES,
} from "./lms-schema";
import { SCHOOL_COUNSELOR_OUTREACH as O } from "./supabase-schema";
import {
  assignOutreachLead,
  cleanCountry,
  isOutreachAssignee,
  isOutreachStatus,
  shortGrade,
  statusesThatMayMoveTo,
  type OutreachAssignee,
  type OutreachStatus,
  type PocDetails,
} from "./school-outreach-rules";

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
//   school_counselor_outreach  the POC, assignee and status, once Send is clicked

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
  [key: string]: unknown;
}

const P = PROGRAMS;
const SD = STUDENT_DETAILS;

// Postgres "undefined_table": school_counselor_outreach has not been created
// yet (scripts/create-school-counselor-outreach.sql is applied by hand).
const UNDEFINED_TABLE = "42P01";

function isMissingOutreachTable(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === UNDEFINED_TABLE &&
    String((err as { message?: unknown }).message).includes(O.table)
  );
}

// Until the outreach table exists, its columns read as null: every lead is
// Pending and unsent, and the tab still works.
const NO_OUTREACH_COLUMNS = `
      NULL AS poc_name, NULL AS poc_designation, NULL AS poc_email,
      NULL AS assigned_to, NULL AS outreach_status, NULL AS sent_at`;

const OUTREACH_COLUMNS = `
      o.${O.pocName} AS poc_name,
      o.${O.pocDesignation} AS poc_designation,
      o.${O.pocEmail} AS poc_email,
      o.${O.assignedTo} AS assigned_to,
      o.${O.outreachStatus} AS outreach_status,
      o.${O.sentAt} AS sent_at`;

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

const text = (value: unknown): string => (toStr(value) ?? "").replace(/\s+/g, " ").trim();

function toLead(row: LeadRow): OutreachLead {
  const country = cleanCountry(toStr(row.country));
  const sentAt = toIso(row.sent_at);
  return {
    id: String(row.id),
    studentName: text(row.student_name) || "Unknown",
    country,
    city: text(row.city),
    grade: shortGrade(text(row.grade)),
    school: text(row.school),
    addedAt: toIso(row.added_at),
    pocName: text(row.poc_name),
    pocDesignation: text(row.poc_designation),
    pocEmail: text(row.poc_email),
    assignedTo: isOutreachAssignee(row.assigned_to) ? row.assigned_to : assignOutreachLead(country),
    status: isOutreachStatus(row.outreach_status) ? row.outreach_status : "Pending",
    sentAt,
  };
}

/** Every Direct lead, newest first. Cached; Send and status updates refresh it. */
export async function getSchoolOutreachLeads(): Promise<OutreachLead[]> {
  const params = [DIRECT_COUNSELOR_ID];
  try {
    return (await query<LeadRow>(CACHE_TAG, leadsSql(false), params)).map(toLead);
  } catch (err) {
    if (!isMissingOutreachTable(err)) throw err;
    return (await query<LeadRow>(CACHE_TAG, leadsSql(false, false), params)).map(toLead);
  }
}

/** Sending needs school_counselor_outreach, which is created by hand. */
export class OutreachTableMissingError extends Error {
  constructor() {
    super(`${O.table} does not exist yet: apply scripts/create-school-counselor-outreach.sql.`);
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
    if (isMissingOutreachTable(err)) throw new OutreachTableMissingError();
    throw err;
  }
}

/**
 * Records that outreach is being sent for a program, before the webhook is
 * called. Returns false if it was already recorded: the unique program_id
 * makes this the guard against a double click or two people sending at once.
 */
export async function claimOutreachSend(
  programId: string,
  poc: PocDetails,
  assignedTo: OutreachAssignee
): Promise<boolean> {
  const rows = await mutate(
    `INSERT INTO ${O.table} (${O.programId}, ${O.pocName}, ${O.pocDesignation}, ${O.pocEmail}, ${O.assignedTo})
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (${O.programId}) DO NOTHING
     RETURNING ${O.programId}`,
    [programId, poc.pocName, poc.pocDesignation, poc.pocEmail, assignedTo]
  );
  return rows.length > 0;
}

/** Undoes a claim when the webhook call failed, so Send can be tried again. Only an untouched (Pending) claim is removed. */
export async function releaseOutreachSend(programId: string): Promise<void> {
  await mutate(
    `DELETE FROM ${O.table} WHERE ${O.programId} = $1 AND ${O.outreachStatus} = 'Pending'`,
    [programId]
  );
}

export type StatusUpdateResult = "updated" | "not-found" | "out-of-order";

/** Applies a status Make reported. Status only moves forward. */
export async function updateOutreachStatus(
  programId: string,
  status: OutreachStatus
): Promise<StatusUpdateResult> {
  const updated = await mutate(
    `UPDATE ${O.table}
     SET ${O.outreachStatus} = $2, ${O.statusUpdatedAt} = now()
     WHERE ${O.programId} = $1 AND ${O.outreachStatus} = ANY($3::text[])
     RETURNING ${O.programId}`,
    [programId, status, statusesThatMayMoveTo(status)]
  );
  if (updated.length > 0) return "updated";

  const exists = await mutate(`SELECT 1 FROM ${O.table} WHERE ${O.programId} = $1`, [programId]);
  return exists.length > 0 ? "out-of-order" : "not-found";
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
