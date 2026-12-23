import { fetchAllRecordsUncached, getField } from "./airtable";
import { getAllCounselors } from "./counselors";
import { mutate, toStr } from "./lms-db";
import { buildPartnerCsv, countStudents, type StudentCounts } from "./partner-export";
import { COUNSELOR_CONTACTS as CT } from "./supabase-schema";

const STUDENT_PIPELINE_BASE = "appyvj8Xh10kGWbJN";
const COUNSELOR_RECORDS_TABLE = "tblzcy02PoVxhAXId";
const DISCOVERY_CALL_TABLE = "tblCQAqQEbO1cHavW";
const APPLICATION_TABLE = "tblpsa6QdGW9qmyll";

/**
 * The partners in `counselorIds`, or every partner, dead leads included. Each student table is read once, whole,
 * and joined in memory: fetching per partner would be thousands of requests.
 * Uncached because these tables are too big for Next's data cache.
 */
export async function getPartnerExportCsv(counselorIds?: string[]): Promise<string> {
  const [counselors, contacts, links, applications, discoveryCalls] = await Promise.all([
    getAllCounselors(),
    mutate<{ counselor_id: string | null; name: string | null; email: string | null }>(
      `SELECT ${CT.counselorId} AS counselor_id, ${CT.name} AS name, ${CT.email} AS email
         FROM ${CT.table}
        ORDER BY ${CT.id}`
    ),
    fetchAllRecordsUncached(STUDENT_PIPELINE_BASE, COUNSELOR_RECORDS_TABLE, {
      fields: ["Counselor ID", "Research Scholar Application", "Parent Discovery Call"],
    }),
    fetchAllRecordsUncached(STUDENT_PIPELINE_BASE, APPLICATION_TABLE, {
      fields: ["Student Email ID", "Follow Up Status"],
    }),
    fetchAllRecordsUncached(STUDENT_PIPELINE_BASE, DISCOVERY_CALL_TABLE, {
      fields: ["Student Email ID"],
    }),
  ]);

  // The Airtable layer returns nothing on an auth failure; a file of zeros
  // would look like real data.
  if (counselors.length === 0 || links.length === 0) {
    throw new Error("Airtable returned no partners or no counselor records");
  }

  const applicationsById = new Map(applications.map((r) => [r.id, r]));
  const discoveryById = new Map(discoveryCalls.map((r) => [r.id, r]));

  const linksByCounselor = new Map<string, { applicationIds: Set<string>; discoveryIds: Set<string> }>();
  for (const record of links) {
    const counselorId = getField<string>(record, "Counselor ID");
    if (!counselorId) continue;
    let entry = linksByCounselor.get(counselorId);
    if (!entry) {
      entry = { applicationIds: new Set(), discoveryIds: new Set() };
      linksByCounselor.set(counselorId, entry);
    }
    for (const id of getField<string[]>(record, "Research Scholar Application") ?? []) {
      entry.applicationIds.add(id);
    }
    for (const id of getField<string[]>(record, "Parent Discovery Call") ?? []) {
      entry.discoveryIds.add(id);
    }
  }

  const counts = new Map<string, StudentCounts>();
  for (const [counselorId, { applicationIds, discoveryIds }] of linksByCounselor) {
    counts.set(
      counselorId,
      countStudents(
        [...applicationIds].flatMap((id) => {
          const r = applicationsById.get(id);
          return r
            ? [{
                email: getField<string>(r, "Student Email ID") ?? "",
                followUpStatus: getField<string>(r, "Follow Up Status"),
              }]
            : [];
        }),
        [...discoveryIds].flatMap((id) => {
          const r = discoveryById.get(id);
          return r ? [getField<string>(r, "Student Email ID") ?? ""] : [];
        })
      )
    );
  }

  const pocs = new Map<string, { names: string[]; emails: string[] }>();
  for (const contact of contacts) {
    if (!contact.counselor_id) continue;
    let entry = pocs.get(contact.counselor_id);
    if (!entry) {
      entry = { names: [], emails: [] };
      pocs.set(contact.counselor_id, entry);
    }
    const name = toStr(contact.name);
    const email = toStr(contact.email);
    if (name) entry.names.push(name);
    if (email) entry.emails.push(email);
  }

  const wanted = counselorIds && new Set(counselorIds);
  const partners = (wanted ? counselors.filter((c) => wanted.has(c.counselorId)) : counselors).map(
    (c) => {
      // Contacts are now created in Supabase only; Airtable's lookup covers
      // partners with none there.
      const poc = pocs.get(c.counselorId);
      return {
        ...c,
        pocNames: poc?.names.length ? poc.names : c.pocNames,
        pocEmails: poc?.emails.length ? poc.emails : c.pocEmails,
      };
    }
  );
  return buildPartnerCsv(partners, counts);
}
