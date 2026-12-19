import { notFound } from "next/navigation";
import { getSchoolOutreachLeads } from "@/lib/school-outreach";
import { isOutreachFunctionConfigured } from "@/lib/school-outreach-function";
import SchoolOutreachClient from "./SchoolOutreachClient";

// Admin (CEO) view only. The middleware has already checked the admin cookie
// for the admin secret; the team secret is refused here.
export default async function SchoolOutreachPage({
  params,
}: {
  params: Promise<{ secret: string }>;
}) {
  const { secret } = await params;
  if (secret !== process.env.DASHBOARD_SECRET) notFound();

  const { leads, ready } = await getSchoolOutreachLeads();
  const countries = Array.from(new Set(leads.map((l) => l.country).filter(Boolean))).sort();

  return (
    <SchoolOutreachClient
      leads={leads}
      countries={countries}
      sendingEnabled={ready && isOutreachFunctionConfigured()}
    />
  );
}
