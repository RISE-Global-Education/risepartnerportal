import { revalidateTag } from "next/cache";
import { mutate, query, toBool, toStr } from "./lms-db";
import {
  MENTOR_DETAILS,
  MENTOR_STATUS_HISTORY,
  PROFILES,
  TABLES,
} from "./lms-schema";

/**
 * The mentor roster, read from the RISE LMS (Supabase). Server-only, like
 * lms-db.ts: never import this from a client component.
 *
 * Authorization is the caller's job. This connection enforces nothing, so the
 * route handler must check who is asking before calling setMentorActive or
 * updateMentorRate.
 */

const MENTORS_TAG = "mentors";

/** Currencies the mentor_details.currency enum accepts. */
export const MENTOR_CURRENCIES = ["USD", "INR", "GBP"] as const;
export type MentorCurrency = (typeof MENTOR_CURRENCIES)[number];

export interface Mentor {
  /** profiles.id, the key for every update. */
  profileId: string;
  /** e.g. "MENTOR0904"; null for a mentor with no mentor_details row. */
  mentorId: string | null;
  name: string;
  email: string;
  phone: string | null;
  linkedin: string | null;
  university: string | null;
  /** "125 USD", or null when no rate is set. */
  rate: string | null;
  education: string | null;
  researchAreas: string | null;
  notes: string | null;
  /** YYYY-MM-DD, read as text so no time zone can shift it by a day. */
  interviewDate: string | null;
  resumeUrl: string | null;
  resumeFilename: string | null;
  active: boolean;
  /** False for a mentor profile that has no mentor_details row. */
  hasDetails: boolean;
  /** Why the mentor was last marked inactive; null when active or no reason was given. */
  inactiveReason: string | null;
  /** Who marked them inactive and on what day (YYYY-MM-DD, IST); null when active. */
  inactiveBy: string | null;
  inactiveOn: string | null;
}

interface MentorRow {
  profile_id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  mentor_id: string | null;
  rate: string | number | null;
  currency: string | null;
  university: string | null;
  education: string | null;
  research_interest: string | null;
  linkedin_url: string | null;
  interview_date: string | null;
  notes: string | null;
  resume_url: string | null;
  resume_filename: string | null;
  is_active: boolean | null;
  has_details: boolean | null;
  inactive_reason: string | null;
  inactive_by: string | null;
  inactive_on: string | null;
}

const D = MENTOR_DETAILS;
const H = MENTOR_STATUS_HISTORY;

// Every column is named explicitly. mentor_details also holds bank, passport
// and address data, which must never be selected here.
const SELECT_MENTORS = `
  SELECT p.${PROFILES.id}            AS profile_id,
         p.${PROFILES.fullName}      AS full_name,
         p.${PROFILES.email}         AS email,
         p.${PROFILES.phone}         AS phone,
         d.${D.mentorId}             AS mentor_id,
         d.${D.rate}                 AS rate,
         d.${D.currency}::text       AS currency,
         d.${D.university}           AS university,
         d.${D.education}            AS education,
         d.${D.researchInterest}     AS research_interest,
         d.${D.linkedinUrl}          AS linkedin_url,
         to_char(d.${D.interviewDate}, 'YYYY-MM-DD') AS interview_date,
         d.${D.notes}                AS notes,
         d.${D.resumeUrl}            AS resume_url,
         d.${D.resumeFilename}       AS resume_filename,
         COALESCE(d.${D.isActive}, true) AS is_active,
         (d.${D.profileId} IS NOT NULL)  AS has_details,
         h.${H.reason}               AS inactive_reason,
         h.${H.changedBy}            AS inactive_by,
         to_char(h.${H.changedAt} AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS inactive_on
    FROM ${TABLES.profiles} p
    LEFT JOIN ${TABLES.mentorDetails} d ON d.${D.profileId} = p.${PROFILES.id}
    LEFT JOIN LATERAL (
      SELECT x.${H.reason}, x.${H.changedBy}, x.${H.changedAt}
        FROM ${TABLES.mentorStatusHistory} x
       WHERE x.${H.profileId} = p.${PROFILES.id}
         AND x.${H.isActive} = false
         AND NOT COALESCE(d.${D.isActive}, true)
       ORDER BY x.${H.changedAt} DESC, x.id DESC
       LIMIT 1
    ) h ON true
   WHERE p.${PROFILES.role} = $1`;

/** numeric comes back from pg as a string like "65.0"; show it as "65 USD". */
function formatRate(rate: string | number | null, currency: string | null): string | null {
  if (rate === null || rate === undefined) return null;
  const amount = Number(rate);
  if (!Number.isFinite(amount)) return null;
  return currency ? `${amount} ${currency}` : String(amount);
}

function toMentor(row: MentorRow): Mentor {
  return {
    profileId: String(row.profile_id),
    mentorId: toStr(row.mentor_id),
    name: toStr(row.full_name) ?? "—",
    email: toStr(row.email) ?? "—",
    phone: toStr(row.phone),
    linkedin: toStr(row.linkedin_url),
    university: toStr(row.university),
    rate: formatRate(row.rate, row.currency),
    education: toStr(row.education),
    researchAreas: toStr(row.research_interest),
    notes: toStr(row.notes),
    interviewDate: toStr(row.interview_date),
    resumeUrl: toStr(row.resume_url),
    resumeFilename: toStr(row.resume_filename),
    active: toBool(row.is_active) !== false,
    hasDetails: toBool(row.has_details) === true,
    inactiveReason: toStr(row.inactive_reason),
    inactiveBy: toStr(row.inactive_by),
    inactiveOn: toStr(row.inactive_on),
  };
}

/** Every mentor, active and inactive, by name. */
export async function getMentors(): Promise<Mentor[]> {
  const rows = await query<MentorRow>(
    MENTORS_TAG,
    `${SELECT_MENTORS} ORDER BY lower(p.${PROFILES.fullName}), p.${PROFILES.id}`,
    ["mentor"]
  );
  return rows.map(toMentor);
}

// A write that already succeeded must not be reported as failed because cache
// invalidation couldn't run; reads self-heal within the cache window anyway.
function refreshMentors(): void {
  try {
    revalidateTag(MENTORS_TAG, { expire: 0 });
  } catch (err) {
    console.warn("[Mentors] revalidateTag failed:", err);
  }
}

export type SetActiveResult = "changed" | "unchanged" | "not_found";

/**
 * Marks a mentor active or inactive and logs the change.
 *
 * The flag and its history row are written by one SQL statement, so either both
 * are saved or neither is. Only a profile with the mentor role is touched, and
 * a mentor with no mentor_details row gets one created, because that is where
 * the flag lives. Setting a status the mentor already has changes nothing and
 * logs nothing.
 */
export async function setMentorActive(
  profileId: string,
  active: boolean,
  changedBy: string,
  reason: string | null
): Promise<SetActiveResult> {
  const H = MENTOR_STATUS_HISTORY;
  const changed = await mutate<{ profile_id: string }>(
    `WITH target AS (
       SELECT ${PROFILES.id} AS id
         FROM ${TABLES.profiles}
        WHERE ${PROFILES.id} = $1 AND ${PROFILES.role} = $5
     ),
     upsert AS (
       INSERT INTO ${TABLES.mentorDetails} (${D.profileId}, ${D.isActive})
       SELECT id, $2 FROM target
       ON CONFLICT (${D.profileId}) DO UPDATE
         SET ${D.isActive} = EXCLUDED.${D.isActive}
       WHERE ${TABLES.mentorDetails}.${D.isActive} IS DISTINCT FROM EXCLUDED.${D.isActive}
       RETURNING ${D.profileId} AS profile_id
     )
     INSERT INTO ${TABLES.mentorStatusHistory}
       (${H.profileId}, ${H.isActive}, ${H.changedBy}, ${H.reason})
     SELECT profile_id, $2, $3, $4 FROM upsert
     RETURNING ${H.profileId} AS profile_id`,
    [profileId, active, changedBy, reason, "mentor"]
  );

  if (changed.length > 0) {
    refreshMentors();
    return "changed";
  }

  // Nothing was written: either the mentor already had that status, or the
  // profile is not a mentor at all.
  const exists = await mutate<{ id: string }>(
    `SELECT ${PROFILES.id} AS id FROM ${TABLES.profiles}
      WHERE ${PROFILES.id} = $1 AND ${PROFILES.role} = $2`,
    [profileId, "mentor"]
  );
  return exists.length > 0 ? "unchanged" : "not_found";
}

/**
 * Sets a mentor's rate and currency. Like a status change, a mentor with no
 * mentor_details row is not created here: the rate is an edit of existing
 * details, so it reports not_found instead.
 */
export async function updateMentorRate(
  profileId: string,
  amount: number,
  currency: MentorCurrency
): Promise<"updated" | "not_found"> {
  const updated = await mutate<{ profile_id: string }>(
    `UPDATE ${TABLES.mentorDetails} d
        SET ${D.rate} = $2, ${D.currency} = $3
       FROM ${TABLES.profiles} p
      WHERE d.${D.profileId} = $1
        AND p.${PROFILES.id} = d.${D.profileId}
        AND p.${PROFILES.role} = $4
      RETURNING d.${D.profileId} AS profile_id`,
    [profileId, amount, currency, "mentor"]
  );
  if (updated.length === 0) return "not_found";
  refreshMentors();
  return "updated";
}
