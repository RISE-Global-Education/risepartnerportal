import { NextRequest, NextResponse } from "next/server";
import { refreshSchoolOutreach, updateOutreachStatus } from "@/lib/school-outreach";
import { isOutreachStatus } from "@/lib/school-outreach-rules";
import { OUTREACH_SECRET_HEADER } from "@/lib/school-outreach-webhook";
import { secretMatches } from "@/lib/shared-secret";

/**
 * The callbackUrl Make reports the email sequence's progress to.
 * Body: { leadId, status }, status being "In Progress" or "Completed".
 * Needs the x-outreach-secret header to equal SCHOOL_OUTREACH_CALLBACK_SECRET;
 * with no secret configured, every request is refused.
 */
export async function POST(req: NextRequest) {
  if (
    !secretMatches(req.headers.get(OUTREACH_SECRET_HEADER), process.env.SCHOOL_OUTREACH_CALLBACK_SECRET)
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const leadId = typeof body?.leadId === "string" ? body.leadId.trim() : "";
  const status = body?.status;
  if (!leadId || !isOutreachStatus(status) || status === "Pending") {
    return NextResponse.json(
      { error: 'Send leadId and a status of "In Progress" or "Completed".' },
      { status: 400 }
    );
  }

  const result = await updateOutreachStatus(leadId, status);
  if (result === "not-found") {
    return NextResponse.json({ error: "No outreach was sent for this leadId." }, { status: 404 });
  }
  if (result === "out-of-order") {
    // Status never moves backwards. Not an error worth retrying.
    return NextResponse.json({ ok: true, ignored: "Status was already further along." });
  }

  refreshSchoolOutreach();
  return NextResponse.json({ ok: true });
}
