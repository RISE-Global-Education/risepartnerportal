import { gunzipSync, gzipSync } from "node:zlib";
import { unstable_cache } from "next/cache";
import { fetchAllRecords, fetchAllRecordsUncached, getField } from "./airtable";
import { getAllCounselors } from "./counselors";
import { bucketOf, bucketsBetween, granularityFor, istDay, resolveRange, type Granularity } from "./date-range";
import type { FunnelStage } from "./types";

const STUDENT_PIPELINE_BASE = "appyvj8Xh10kGWbJN";
const DISCOVERY_CALL_TABLE = "tblCQAqQEbO1cHavW";
const APPLICATION_TABLE = "tblpsa6QdGW9qmyll";
const COUNSELOR_RECORDS_TABLE = "tblzcy02PoVxhAXId";
const BROCHURE_DOWNLOADS_TABLE = "tblRIS5zx51SYpkhB";

// --- Raw record types ---

export interface DiscoveryCallRecord {
  id: string;
  email: string;
  createdDate: string; // ISO
  consultationDate: string | null; // ISO
}

// Every discovery call is a lead; this is the part the lead numbers need.
export type LeadRecord = Pick<DiscoveryCallRecord, "id" | "email" | "createdDate">;

export interface ApplicationRecord {
  id: string;
  name: string;
  email: string;
  followUpStatus: string | null;
  createdDate: string; // ISO
  interviewDate: string | null;
  lastModified: string; // ISO
  clientDate: string | null; // ISO, parsed from "Client Date" field (DD/MM/YYYY)
}

export interface BrochureDownloadRecord {
  id: string;
  date: string; // ISO
}

export interface CounselorRecord {
  counselorId: string;
  discoveryCallIds: string[];
  applicationIds: string[];
}

// --- Fetchers ---

// The Parent Discovery Call table feeds both the discovery-call and the leads
// analytics. Its raw records are over unstable_cache's 2MB item limit (and grow
// daily), so they can't be cached as they are: an over-limit item is never stored
// and the page was left with an old cached copy missing recent leads. They are
// fetched uncached here, and cached only in the packed form below.
async function getDiscoveryTableUncached(): Promise<DiscoveryCallRecord[]> {
  const records = await fetchAllRecordsUncached(STUDENT_PIPELINE_BASE, DISCOVERY_CALL_TABLE, {
    fields: ["Created", "Consultation Date", "Student Email ID"],
  });

  return records.map((r) => ({
    id: r.id,
    email: (getField<string>(r, "Student Email ID") || "").toLowerCase(),
    createdDate: getField<string>(r, "Created") || r.createdTime,
    consultationDate: getField<string>(r, "Consultation Date") || null,
  }));
}

interface DashboardData {
  discoveryCalls: DiscoveryCallRecord[];
  applications: ApplicationRecord[];
  counselorRecords: CounselorRecord[];
  brochureDownloads: BrochureDownloadRecord[];
  counselorNames: [string, string][]; // counselor ID, company name
}

const CACHE_ITEM_LIMIT = 2 * 1024 * 1024;

// Reading every table takes about a minute, so the data is cached once and any
// date range is computed from it in memory. Caching results per range instead
// would mean that wait for every new range someone picks. It is gzipped to stay
// under the 2MB limit; after the first load, refreshes happen in the background.
const getPackedDashboardData = unstable_cache(
  async (): Promise<string> => {
    // Airtable allows ~5 requests/second per base, and the three big Student
    // Pipeline tables are many pages each. Reading them one after another keeps
    // the request rate down; fetching them together tripped Airtable's rate limit.
    // The Counselor DB is a different base, so it can run alongside.
    const counselorsPromise = getAllCounselors();
    counselorsPromise.catch(() => {}); // awaited below; avoids an unhandled rejection if an earlier step throws first
    const discoveryCalls = await getDiscoveryTableUncached();
    const applications = await getAllApplications();
    const counselorRecords = await getAllCounselorRecords();
    const brochureDownloads = await getAllBrochureDownloads();
    const counselors = await counselorsPromise;

    const data: DashboardData = {
      discoveryCalls,
      applications,
      counselorRecords,
      brochureDownloads,
      counselorNames: counselors.map((c) => [c.counselorId, c.companyName]),
    };
    const packed = gzipSync(JSON.stringify(data)).toString("base64");
    if (packed.length > CACHE_ITEM_LIMIT * 0.8) {
      console.warn(`[Dashboard] Packed data is ${packed.length} bytes, close to the ${CACHE_ITEM_LIMIT} byte cache limit`);
    }
    return packed;
  },
  ["dashboard-data-v1"], // bump when DashboardData changes shape
  { revalidate: 300 }
);

// The last successful read, kept in memory (per server instance, best effort).
// If a refresh fails, for example Airtable is still rate limiting after the
// retries, show these numbers instead of an error page.
let lastGoodData: string | null = null;
let readInFlight: Promise<string> | null = null;
// Unpacked once per refresh, not per request. Treat it as read-only.
let unpacked: { packed: string; data: DashboardData } | null = null;

async function getDashboardData(): Promise<DashboardData> {
  let packed: string;
  try {
    // Requests that arrive during the slow first read share it.
    readInFlight ??= getPackedDashboardData().finally(() => {
      readInFlight = null;
    });
    packed = await readInFlight;
    lastGoodData = packed;
  } catch (err) {
    if (!lastGoodData) throw err;
    console.warn("[Dashboard] Refresh failed, showing the last good numbers:", err);
    packed = lastGoodData;
  }
  if (unpacked?.packed !== packed) {
    unpacked = { packed, data: JSON.parse(gunzipSync(Buffer.from(packed, "base64")).toString("utf8")) };
  }
  return unpacked.data;
}

/** `period` is a range key from date-range.ts. */
export async function getDashboardAnalytics(period: string): Promise<AnalyticsData> {
  const data = await getDashboardData();
  return computeAnalytics(
    data.discoveryCalls,
    data.applications,
    data.counselorRecords,
    new Map(data.counselorNames),
    period,
    data.discoveryCalls,
    data.brochureDownloads
  );
}

export async function getAllBrochureDownloads(): Promise<BrochureDownloadRecord[]> {
  // Only the "Date" field is fetched — keeps the cached payload well under
  // unstable_cache's 2MB item limit, which an unfiltered fetch of this table was
  // starting to exceed.
  //
  // "Date" is the real download time. Airtable's own createdTime is when the row
  // was inserted, which is wrong for backfilled rows (they would all pile onto the
  // backfill day), so it is only the fallback for a row with no usable "Date".
  const records = await fetchAllRecords(STUDENT_PIPELINE_BASE, BROCHURE_DOWNLOADS_TABLE, {
    fields: ["Date"],
  });
  return records.map((r) => {
    const raw = getField<string>(r, "Date");
    const date = raw && !isNaN(new Date(raw).getTime()) ? new Date(raw).toISOString() : r.createdTime;
    return { id: r.id, date };
  });
}

function parseClientDate(raw: string | null): string | null {
  if (!raw) return null;
  // Airtable returns ISO date string (YYYY-MM-DD)
  return new Date(raw).toISOString();
}

export async function getAllApplications(): Promise<ApplicationRecord[]> {
  const records = await fetchAllRecords(STUDENT_PIPELINE_BASE, APPLICATION_TABLE, {
    fields: ["Name", "Student Email ID", "Follow Up Status", "Created", "Interview Date", "Last Modified", "Client Date"],
  });

  return records.map((r) => ({
    id: r.id,
    name: getField<string>(r, "Name") || "Unknown",
    email: (getField<string>(r, "Student Email ID") || "").toLowerCase(),
    followUpStatus: getField<string>(r, "Follow Up Status") || null,
    createdDate: getField<string>(r, "Created") || r.createdTime,
    interviewDate: getField<string>(r, "Interview Date") || null,
    lastModified: getField<string>(r, "Last Modified") || r.createdTime,
    clientDate: parseClientDate(getField<string>(r, "Client Date") || null),
  }));
}

export async function getAllCounselorRecords(): Promise<CounselorRecord[]> {
  const records = await fetchAllRecords(STUDENT_PIPELINE_BASE, COUNSELOR_RECORDS_TABLE, {
    fields: ["Counselor ID", "Research Scholar Application", "Parent Discovery Call"],
  });

  return records.map((r) => ({
    counselorId: getField<string>(r, "Counselor ID") || "",
    discoveryCallIds: getField<string[]>(r, "Parent Discovery Call") || [],
    applicationIds: getField<string[]>(r, "Research Scholar Application") || [],
  }));
}

// --- Stage classification (mirrors students.ts logic) ---

// "Interview" was a distinct FunnelStage; these statuses now classify as "Application".
const APPLICATION_STATUSES = new Set<string | null>([
  null, "", "SWA1", "SWA2", "SWA3", "Call Shortlisting",
  "Interview Completed", "AWA1", "AWA2", "AWA3", "Call Payment",
]);
const CLIENT_STATUSES = new Set<string | null>(["Client"]);

function getStageFromFollowUp(status: string | null): FunnelStage {
  if (!status || APPLICATION_STATUSES.has(status)) return "Application";
  if (CLIENT_STATUSES.has(status)) return "Client";
  return "Application";
}

// --- Time helpers ---

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // UTC+5:30

function daysAgo(days: number): Date {
  // Midnight IST today, expressed as UTC
  const nowIST = new Date(Date.now() + IST_OFFSET_MS);
  nowIST.setUTCHours(0, 0, 0, 0);
  nowIST.setUTCDate(nowIST.getUTCDate() - days);
  return new Date(nowIST.getTime() - IST_OFFSET_MS);
}

function daysBetween(d1: string, d2: string): number {
  const ms = Math.abs(new Date(d2).getTime() - new Date(d1).getTime());
  return ms / (1000 * 60 * 60 * 24);
}

// --- Compute analytics ---

export interface AnalyticsData {
  // Section 1: Pipeline snapshot
  stageCounts: Record<FunnelStage, number>;
  stageCountsPrevious: Record<FunnelStage, number>;

  // Section 2: Flow over time
  granularity: Granularity; // what one point in discoveryLeadsOverTime covers
  // Every day on record, whatever the range, so the chart can scroll and zoom by itself.
  leadsOverTime: { date: string; leads: number; applications: number; brochureDownloads: number; clients: number }[];

  // Section 3: Conversion & drop-off
  conversionFunnel: { stage: string; count: number; rate: number }[];
  dropOffs: { stage: string; count: number }[];

  // Section 4: Velocity
  velocity: { label: string; avgDays: number | null; count: number }[]; // null when nobody moved in the range

  // Section 5: Counselor insights
  topCounselors: { name: string; total: number; Lead: number; Application: number; Client: number }[];
  counselorActivity: { name: string; lastReferralDate: string; totalStudents: number; isActive: boolean }[];

  // Section 6: Discovery call analytics
  discoveryLeadsOverTime: { date: string; count: number }[];
  discoverySummary: { totalLeads: number; totalConsultations: number };
}

export function computeAnalytics(
  leads: LeadRecord[],
  applications: ApplicationRecord[],
  counselorRecords: CounselorRecord[],
  counselorNameMap: Map<string, string>,
  period: string,
  discoveryCalls: DiscoveryCallRecord[] = [],
  brochureDownloads: BrochureDownloadRecord[] = []
): AnalyticsData {
  const range = resolveRange(period);
  const inRange = (dateStr: string) => {
    const ms = new Date(dateStr).getTime();
    return (range.startMs === null || ms >= range.startMs) && ms < range.endMs;
  };
  const inPrevious = (dateStr: string) => {
    if (range.startMs === null || range.prevStartMs === null) return false;
    const ms = new Date(dateStr).getTime();
    return ms >= range.prevStartMs && ms < range.startMs;
  };

  // Deduplicate: applications take priority over discovery calls
  const applicationEmails = new Set(applications.map((a) => a.email).filter(Boolean));
  const uniqueLeads = leads.filter((l) => l.email && !applicationEmails.has(l.email));

  // --- STAGE COUNTS (current period) ---
  const stageCounts: Record<FunnelStage, number> = { Lead: 0, Application: 0, Client: 0 };
  const stageCountsPrevious: Record<FunnelStage, number> = { Lead: 0, Application: 0, Client: 0 };

  // Leads
  for (const lead of uniqueLeads) {
    if (inRange(lead.createdDate)) stageCounts.Lead++;
    if (inPrevious(lead.createdDate)) {
      stageCountsPrevious.Lead++;
    }
  }

  // Applications (including all non-drop statuses)
  // For Client stage, use clientDate; for others, use lastModified
  for (const app of applications) {
    if (app.followUpStatus === "Drop") continue;
    const stage = getStageFromFollowUp(app.followUpStatus);
    if (stage === "Client") {
      if (!app.clientDate) continue;
      if (inRange(app.clientDate)) stageCounts.Client++;
      if (inPrevious(app.clientDate)) {
        stageCountsPrevious.Client++;
      }
    } else {
      if (inRange(app.lastModified)) stageCounts[stage]++;
      if (inPrevious(app.lastModified)) {
        stageCountsPrevious[stage]++;
      }
    }
  }

  // --- TIME SERIES ---
  const clientDates = applications
    .filter((a) => a.followUpStatus === "Client" && a.clientDate)
    .map((a) => a.clientDate as string);
  const series = {
    leads: leads.map((l) => l.createdDate),
    applications: applications.map((a) => a.createdDate),
    brochureDownloads: brochureDownloads.map((d) => d.date),
    clients: clientDates,
  };

  // History starts at the first record. Years before 2015 are typos; one would
  // otherwise stretch the axis back by centuries.
  const today = resolveRange("all").to;
  const firstDay =
    Object.values(series).flat()
      .map((d) => istDay(new Date(d).getTime()))
      .reduce((min, d) => (d >= "2015-01-01" && d < min ? d : min), today);
  const chartFrom = range.from ?? firstDay;
  const granularity = granularityFor(chartFrom, range.to);

  const days = new Map(
    bucketsBetween(firstDay, today, "day").map((date) => [
      date,
      { date, leads: 0, applications: 0, brochureDownloads: 0, clients: 0 },
    ])
  );
  for (const name of Object.keys(series) as (keyof typeof series)[]) {
    for (const date of series[name]) {
      const day = days.get(istDay(new Date(date).getTime()));
      if (day) day[name]++;
    }
  }
  const leadsOverTime = Array.from(days.values());

  // --- CONVERSION FUNNEL ---
  // Follows the people who came in during the range, and how far they have got so far.
  const rangeLeads = uniqueLeads.filter((l) => inRange(l.createdDate));
  const rangeApplications = applications.filter((a) => inRange(a.createdDate));
  const totalLeads = rangeLeads.length + rangeApplications.length;
  const totalApplications = rangeApplications.filter((a) => a.followUpStatus !== "Drop").length;
  const totalClients = rangeApplications.filter(
    (a) => CLIENT_STATUSES.has(a.followUpStatus)
  ).length;

  const conversionFunnel = [
    { stage: "Lead", count: totalLeads, rate: 100 },
    { stage: "Application", count: totalApplications, rate: totalLeads > 0 ? Math.round((totalApplications / totalLeads) * 100) : 0 },
    { stage: "Client", count: totalClients, rate: totalApplications > 0 ? Math.round((totalClients / totalApplications) * 100) : 0 },
  ];

  // --- DROP-OFF ANALYSIS ---
  const dropByStage: Record<string, number> = {
    Lead: 0,
    Application: rangeApplications.filter((a) => a.followUpStatus === "Drop").length,
  };

  // Leads who never applied (not in applications table and older than 30 days)
  const thirtyDaysAgo = daysAgo(30);
  for (const lead of rangeLeads) {
    if (new Date(lead.createdDate) < thirtyDaysAgo) {
      dropByStage["Lead"]++;
    }
  }

  const dropOffs = Object.entries(dropByStage)
    .map(([stage, count]) => ({ stage, count }))
    .filter((d) => d.count > 0);

  // --- VELOCITY ---
  const leadToAppDays: number[] = [];
  const appToClientDays: number[] = [];

  // Build email→lead created date map
  const leadDateMap = new Map<string, string>();
  for (const lead of leads) {
    if (lead.email) leadDateMap.set(lead.email, lead.createdDate);
  }

  for (const app of applications) {
    if (app.followUpStatus === "Drop") continue;

    // Lead → Application
    const leadDate = leadDateMap.get(app.email);
    if (leadDate && inRange(app.createdDate)) {
      const d = daysBetween(leadDate, app.createdDate);
      if (d >= 0 && d < 365) leadToAppDays.push(d);
    }

    // Application → Client
    // Without a Client Date there is no telling when they joined, so those only count in all time.
    if (
      CLIENT_STATUSES.has(app.followUpStatus) &&
      (app.clientDate ? inRange(app.clientDate) : range.startMs === null)
    ) {
      const d = daysBetween(app.createdDate, app.lastModified);
      if (d >= 0 && d < 365) appToClientDays.push(d);
    }
  }

  const avg = (arr: number[]) => arr.length > 0 ? Math.round(arr.reduce((s, v) => s + v, 0) / arr.length) : null;

  const velocity = [
    { label: "Lead → Application", avgDays: avg(leadToAppDays), count: leadToAppDays.length },
    { label: "Application → Client", avgDays: avg(appToClientDays), count: appToClientDays.length },
  ];

  // --- COUNSELOR INSIGHTS ---
  // Build maps: applicationId → app, discoveryCallId → lead
  const appById = new Map(applications.map((a) => [a.id, a]));
  const leadById = new Map(leads.map((l) => [l.id, l]));

  const counselorStatsMap = new Map<string, {
    total: number; // in the range, like the stage counts
    allTimeTotal: number;
    Lead: number;
    Application: number;
    Client: number;
    latestDate: string;
  }>();

  for (const cr of counselorRecords) {
    if (!cr.counselorId) continue;
    const stats = counselorStatsMap.get(cr.counselorId) || {
      total: 0, allTimeTotal: 0, Lead: 0, Application: 0, Client: 0, latestDate: "",
    };

    for (const appId of cr.applicationIds) {
      const app = appById.get(appId);
      if (!app || app.followUpStatus === "Drop") continue;
      const stage = getStageFromFollowUp(app.followUpStatus);
      stats.allTimeTotal++;
      if (inRange(app.createdDate)) {
        stats[stage]++;
        stats.total++;
      }
      if (app.createdDate > stats.latestDate) stats.latestDate = app.createdDate;
    }

    for (const leadId of cr.discoveryCallIds) {
      const lead = leadById.get(leadId);
      if (!lead) continue;
      // Only count as Lead if not already in applications
      if (!applicationEmails.has(lead.email)) {
        stats.allTimeTotal++;
        if (inRange(lead.createdDate)) {
          stats.Lead++;
          stats.total++;
        }
        if (lead.createdDate > stats.latestDate) stats.latestDate = lead.createdDate;
      }
    }

    counselorStatsMap.set(cr.counselorId, stats);
  }

  const topCounselors = Array.from(counselorStatsMap.entries())
    .map(([counselorId, stats]) => ({
      name: counselorNameMap.get(counselorId) || counselorId,
      total: stats.total,
      Lead: stats.Lead,
      Application: stats.Application,
      Client: stats.Client,
    }))
    .filter((c) => c.total > 0)
    .sort((a, b) => b.total - a.total)
    .slice(0, 10);

  // Active or cold is about today, so this ignores the range.
  const sixtyDaysAgo = daysAgo(60);
  const counselorActivity = Array.from(counselorStatsMap.entries())
    .map(([counselorId, stats]) => ({
      name: counselorNameMap.get(counselorId) || counselorId,
      lastReferralDate: stats.latestDate,
      totalStudents: stats.allTimeTotal,
      isActive: stats.latestDate ? new Date(stats.latestDate) >= sixtyDaysAgo : false,
    }))
    .filter((c) => c.totalStudents > 0)
    .sort((a, b) => b.lastReferralDate.localeCompare(a.lastReferralDate));

  // --- DISCOVERY CALL ANALYTICS ---
  const discoveryLeadsMap = new Map<string, number>(
    bucketsBetween(chartFrom, range.to, granularity).map((date) => [date, 0])
  );
  let discoveryTotalLeads = 0;
  let discoveryTotalConsultations = 0;

  for (const dc of discoveryCalls) {
    // Leads created in period
    if (inRange(dc.createdDate)) {
      const key = bucketOf(istDay(new Date(dc.createdDate).getTime()), granularity);
      discoveryLeadsMap.set(key, (discoveryLeadsMap.get(key) || 0) + 1);
      discoveryTotalLeads++;
    }

    // Consultations that happened in period (by consultationDate)
    if (dc.consultationDate && inRange(dc.consultationDate)) {
      discoveryTotalConsultations++;
    }
  }

  const toSortedArray = (map: Map<string, number>) =>
    Array.from(map.entries())
      .map(([date, count]) => ({ date, count }))
      .sort((a, b) => a.date.localeCompare(b.date));

  const discoveryLeadsOverTime = toSortedArray(discoveryLeadsMap);
  const discoverySummary = { totalLeads: discoveryTotalLeads, totalConsultations: discoveryTotalConsultations };

  return {
    stageCounts,
    stageCountsPrevious,
    leadsOverTime,
    granularity,
    conversionFunnel,
    dropOffs,
    velocity,
    topCounselors,
    counselorActivity,
    discoveryLeadsOverTime,
    discoverySummary,
  };
}
