import { mutate, query, toStr } from "./lms-db";
import { PAPERS, TABLES } from "./lms-schema";
import { senderForCountry, type Sender } from "./publication-email-content";

/**
 * Papers that have a publication URL, read from the RISE LMS (Supabase).
 * Server-only, like lms-db.ts: never import this from a client component.
 *
 * Authorization is the caller's job (the page sits behind the secret-path
 * middleware; the content route checks the cookies itself).
 */

const TAG = "publications";

export interface Publication {
  id: string;
  studentName: string;
  topic: string | null;
  journal: string | null;
  url: string;
  status: string | null;
  country: string | null;
  /** Whose inbox the outreach goes out from, by the student's country. */
  sender: Sender;
  /** The student's school counselor, or null when blank or "NA". */
  counselorName: string | null;
  counselorEmail: string | null;
}

/** "NA", "N/A", "none" and the like are what students type when they have no counselor. */
function realValue(value: unknown): string | null {
  const v = toStr(value)?.trim() ?? null;
  if (!v) return null;
  return /^(n\/?a|none|nil|-+)$/i.test(v) ? null : v;
}

const SELECT = `
  ${PAPERS.id}::text AS id,
  full_name AS student_name,
  ${PAPERS.researchTopic} AS topic,
  ${PAPERS.journal} AS journal,
  ${PAPERS.publicationUrl} AS url,
  ${PAPERS.status} AS status,
  ${PAPERS.country} AS country,
  ${PAPERS.counselorName} AS counselor_name,
  ${PAPERS.counselorEmail} AS counselor_email
`;

interface Row {
  id: string;
  student_name: string;
  topic: unknown;
  journal: unknown;
  url: string;
  status: unknown;
  country: unknown;
  counselor_name: unknown;
  counselor_email: unknown;
}

function toPublication(r: Row): Publication {
  return {
    id: r.id,
    studentName: r.student_name,
    topic: toStr(r.topic),
    journal: toStr(r.journal),
    url: r.url,
    status: toStr(r.status),
    country: toStr(r.country),
    sender: senderForCountry(toStr(r.country)),
    counselorName: realValue(r.counselor_name),
    counselorEmail: realValue(r.counselor_email),
  };
}

export async function getPublications(): Promise<Publication[]> {
  const rows = await query<Row>(
    TAG,
    `SELECT ${SELECT} FROM ${TABLES.papersSubmitted}
     WHERE ${PAPERS.publicationUrl} IS NOT NULL AND btrim(${PAPERS.publicationUrl}) <> ''
     ORDER BY ${PAPERS.updatedAt} DESC`
  );
  return rows.map(toPublication);
}

/**
 * One paper, read fresh from the database (never the 60 second cache): the send
 * route uses it, so a counselor email or status edited a moment ago is what gets
 * used, not the old value.
 */
export async function getPublication(id: string): Promise<Publication | null> {
  const rows = await mutate<Row>(
    `SELECT ${SELECT} FROM ${TABLES.papersSubmitted}
     WHERE ${PAPERS.id} = $1
       AND ${PAPERS.publicationUrl} IS NOT NULL AND btrim(${PAPERS.publicationUrl}) <> ''`,
    [id]
  );
  return rows[0] ? toPublication(rows[0]) : null;
}
