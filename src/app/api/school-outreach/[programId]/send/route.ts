import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-access";
import {
  findPriorOutreach,
  getSchoolOutreachLead,
  isUnsubscribed,
  OutreachTableMissingError,
  queueOutreach,
  refreshSchoolOutreach,
  releaseUnsentOutreach,
} from "@/lib/school-outreach";
import { isOutreachFunctionConfigured, sendFirstEmail } from "@/lib/school-outreach-function";
import { parsePocDetails } from "@/lib/school-outreach-rules";
import { parseContent } from "../../../../../../supabase/functions/school-outreach/email";

// The ID only ever reaches SQL as a parameter, so this is a sanity bound, not a
// safety check: a real program ID is short, printable text.
const PROGRAM_ID = /^[\x21-\x7e]{1,100}$/;

// Email 1 is sent while the admin waits (see sendFirstEmail's timeout).
export const maxDuration = 60;

/**
 * Starts a Direct lead's school counselor outreach: saves the POC the admin
 * entered and the emails they approved, then has the school-outreach Edge Function send Email 1 right away.
 * pg_cron sends Emails 2 and 3 later. Body: { pocName, pocDesignation, pocEmail, content: { subject, emails, gapDays }, confirmPriorOutreach? }.
 * If the POC email was already used for another student, answers 409 with
 * `priorOutreach` and queues nothing, until resent with confirmPriorOutreach: true.
 *
 * The student's details are read from the database here, never taken from
 * the request, so only the POC fields and the emails come from the browser.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ programId: string }> }
) {
  if (!isAdmin(req.cookies)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
  const content = parseContent(body?.content);
  if (!content.ok) return NextResponse.json({ error: content.error }, { status: 400 });

  if (!isOutreachFunctionConfigured()) {
    return NextResponse.json({ error: "Sending is not set up yet." }, { status: 503 });
  }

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

  if (await isUnsubscribed(poc.value.pocEmail)) {
    return NextResponse.json(
      { error: "This counselor's email is on the Unsubscribe List." },
      { status: 409 }
    );
  }

  // A counselor already emailed for another student is not emailed again
  // unless the admin has seen the earlier outreach and confirmed.
  if (body.confirmPriorOutreach !== true) {
    const priorOutreach = await findPriorOutreach(poc.value.pocEmail, programId);
    if (priorOutreach.length > 0) {
      return NextResponse.json(
        { error: "This counselor has already been contacted.", priorOutreach },
        { status: 409 }
      );
    }
  }

  let queued;
  try {
    queued = await queueOutreach(lead, poc.value, content.value);
  } catch (err) {
    if (err instanceof OutreachTableMissingError) {
      console.error("[School outreach]", err.message);
      return NextResponse.json({ error: "Sending is not set up yet." }, { status: 503 });
    }
    throw err;
  }
  if (!queued) {
    return NextResponse.json({ error: "Outreach was already sent for this student." }, { status: 409 });
  }

  const result = await sendFirstEmail(programId);
  if (result.status === "sent") {
    refreshSchoolOutreach();
    return NextResponse.json({ ok: true });
  }

  // "not_sent": the function already deleted the row. "unknown": delete it only
  // if the function never picked it up; otherwise Email 1 may have gone out.
  const retryable = result.status === "not_sent" || (await releaseUnsentOutreach(programId));
  refreshSchoolOutreach();
  console.error(`[School outreach] Email 1 for ${programId}: ${result.status}: ${result.error}`);
  return NextResponse.json(
    {
      error: retryable
        ? `Email 1 was not sent: ${result.error} Try again.`
        : `Email 1 may have gone out, but it could not be confirmed: ${result.error}`,
    },
    { status: 502 }
  );
}
