import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-access";
import {
  claimOutreachSend,
  getSchoolOutreachLead,
  OutreachTableMissingError,
  refreshSchoolOutreach,
  releaseOutreachSend,
} from "@/lib/school-outreach";
import { buildWebhookPayload, parsePocDetails } from "@/lib/school-outreach-rules";
import { getOutreachWebhookConfig, postOutreachWebhook } from "@/lib/school-outreach-webhook";

// The ID only ever reaches SQL as a parameter, so this is a sanity bound, not a
// safety check: a real program ID is short, printable text.
const PROGRAM_ID = /^[\x21-\x7e]{1,100}$/;

/**
 * Sends a Direct lead's school counselor outreach: saves the POC the admin
 * entered, then hands the lead to the Make scenario that runs the email
 * sequence. Body: { pocName, pocDesignation, pocEmail }.
 *
 * The student's details are read from the database here, never taken from
 * the request, so only the three POC fields come from the browser.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ programId: string }> }
) {
  if (!isAdmin(req.cookies)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const config = getOutreachWebhookConfig();
  if (!config) {
    return NextResponse.json({ error: "Sending is not set up yet." }, { status: 503 });
  }

  const { programId } = await params;
  if (!PROGRAM_ID.test(programId)) {
    return NextResponse.json({ error: "Invalid student." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const poc = parsePocDetails(body ?? {});
  if (!poc.ok) return NextResponse.json({ error: poc.error }, { status: 400 });

  let lead;
  try {
    lead = await getSchoolOutreachLead(programId);
  } catch (err) {
    if (err instanceof OutreachTableMissingError) {
      console.error("[School outreach]", err.message);
      return NextResponse.json({ error: "Sending is not set up yet." }, { status: 503 });
    }
    throw err;
  }
  if (!lead) return NextResponse.json({ error: "Student not found." }, { status: 404 });

  // Claim first: the unique program_id stops a second send even if two
  // requests arrive together. A failed webhook call releases the claim.
  if (!(await claimOutreachSend(programId, poc.value, lead.assignedTo))) {
    return NextResponse.json({ error: "Outreach was already sent for this student." }, { status: 409 });
  }

  const payload = buildWebhookPayload(lead, poc.value, config.callbackUrl);
  if (!(await postOutreachWebhook(config.webhookUrl, payload))) {
    await releaseOutreachSend(programId);
    return NextResponse.json(
      { error: "The email sequence could not be started. Nothing was sent; try again." },
      { status: 502 }
    );
  }

  refreshSchoolOutreach();
  return NextResponse.json({ ok: true });
}
