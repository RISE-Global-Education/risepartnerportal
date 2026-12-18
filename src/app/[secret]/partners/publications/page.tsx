import { getPublications } from "@/lib/publications";
import { getOutreachSummaries } from "@/lib/publication-outreach";
import PublicationsClient from "./PublicationsClient";

// The sequence state changes as the daily cron runs, so this page is never
// served from a cache.
export const dynamic = "force-dynamic";

export default async function PublicationsPage() {
  const [publications, outreach] = await Promise.all([getPublications(), getOutreachSummaries()]);
  // Shown in the page so nobody thinks a test mail goes to the real counselor.
  const testRecipient = process.env.PUBLICATION_EMAIL_TEST_TO?.trim() || null;
  return (
    <PublicationsClient
      testRecipient={testRecipient}
      publications={publications.map((p) => ({ ...p, outreach: outreach[p.id] ?? null }))}
    />
  );
}
