// The "Export All" CSV on Partners → Calls: one row per partner email, with that
// partner's student counts. Pure, so it can be tested; the Airtable reads live
// in partner-export-data.ts.

export interface ExportPartner {
  companyName: string;
  counselorId: string;
  email: string; // "Email ID (s)": may hold several addresses
  country: string;
  capacity: string;
  partnerType: string;
  workshopType: string;
  followUpStatus: string;
  pocNames: string[];
  pocEmails: string[];
  risePoc: string[];
}

export interface StudentCounts {
  leads: number;
  applications: number;
  interviews: number;
  clients: number;
}

export interface ExportApplication {
  email: string;
  followUpStatus: string | null;
}

// The export reports Interviews separately, unlike the portal's funnel, which
// folds these statuses into Application.
const INTERVIEW_STATUSES = new Set(["Interview Completed", "AWA1", "AWA2", "AWA3", "Call Payment"]);

/**
 * Dropped applications are not counted, and a discovery call whose email
 * already has a live application is the same student, not a second lead.
 */
export function countStudents(
  applications: ExportApplication[],
  discoveryEmails: string[]
): StudentCounts {
  const counts: StudentCounts = { leads: 0, applications: 0, interviews: 0, clients: 0 };
  const applied = new Set<string>();

  for (const { email, followUpStatus } of applications) {
    if (followUpStatus === "Drop") continue;
    if (email) applied.add(email.toLowerCase());

    if (followUpStatus === "Client") counts.clients++;
    else if (followUpStatus && INTERVIEW_STATUSES.has(followUpStatus)) counts.interviews++;
    else counts.applications++;
  }

  for (const email of discoveryEmails) {
    if (email && applied.has(email.toLowerCase())) continue;
    counts.leads++;
  }

  return counts;
}

export function splitEmails(value: string): string[] {
  const emails = value.split(/[\s,;]+/).filter((part) => part.includes("@"));
  return [...new Set(emails)];
}

// Spreadsheet apps execute cells starting with these as formulas.
function csvCell(value: string | number): string {
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

const HEADER = [
  "Partner Name", "Counselor ID", "Email", "Country", "Capacity", "Partner Type",
  "Workshop Type", "Partnership Status", "POC Name(s)", "POC Email(s)", "POC (RISE)",
  "Leads", "Applications", "Interviews", "Clients", "Total Students",
];

export function buildPartnerCsv(
  partners: ExportPartner[],
  countsByCounselor: Map<string, StudentCounts>
): string {
  const rows: (string | number)[][] = [HEADER];
  const sorted = [...partners].sort((a, b) =>
    a.counselorId < b.counselorId ? -1 : a.counselorId > b.counselorId ? 1 : 0
  );

  for (const p of sorted) {
    const c = countsByCounselor.get(p.counselorId) ??
      { leads: 0, applications: 0, interviews: 0, clients: 0 };
    const emails = splitEmails(p.email);

    // A partner with no email still gets its one row.
    for (const email of emails.length > 0 ? emails : [""]) {
      rows.push([
        p.companyName, p.counselorId, email, p.country.trim(), p.capacity, p.partnerType,
        p.workshopType, p.followUpStatus, p.pocNames.join("; "), p.pocEmails.join("; "),
        p.risePoc.join("; "), c.leads, c.applications, c.interviews, c.clients,
        c.leads + c.applications + c.interviews + c.clients,
      ]);
    }
  }

  // The BOM makes Excel read the file as UTF-8.
  return "\uFEFF" + rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}
