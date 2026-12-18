import { NextRequest, NextResponse } from "next/server";
import { getPublication } from "@/lib/publications";
import { publicationGmailConfig, sendEmail } from "@/lib/gmail";
import { buildFollowUp, hasPlaceholder } from "@/lib/publication-email-content";
import { parseRecipients } from "@/lib/invoice-email-content";
import {
  activateOutreach,
  hasBounced,
  isUnsubscribed,
  noteSentWithoutThread,
  releaseReservation,
  reserveOutreach,
} from "@/lib/publication-outreach";
import { markersToPlain, textToHtml } from "@/lib/email-html";
import { FollowupDelayError, nextSendAfter, parseFollowupDelays } from "@/lib/publication-sequence";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_SUBJECT = 300;
const MAX_BODY = 20_000;


/**
 * Sends the edited outreach mail for one paper to that student's school
 * counselor. This sends real email to real people, so:
 * - The middleware skips /api, so the team and admin cookies are checked first.
 * - The sender inbox (Nicki or Muskaan) follows the student's country in the
 *   database, so the browser cannot pick it.
 * - The recipient is read from the database, never from the request. The
 *   browser only supplies the subject and body the person edited.
 * - Off unless PUBLICATION_EMAILS_ENABLED is exactly "true".
 * - PUBLICATION_EMAIL_TEST_TO, when set, sends to that address instead and
 *   marks the subject [TEST].
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAdmin = req.cookies.get("ceo_auth")?.value === "1";
  const isTeam = !!req.cookies.get("team_auth")?.value;
  if (!isAdmin && !isTeam) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "Invalid publication." }, { status: 400 });
  }

  let body: { subject?: unknown; body?: unknown; followUps?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!subject || !text) {
    return NextResponse.json({ error: "Subject and message are required." }, { status: 400 });
  }
  if (subject.length > MAX_SUBJECT || text.length > MAX_BODY) {
    return NextResponse.json({ error: "The mail is too long." }, { status: 400 });
  }

  // Mails 2 to 4 as the person edited them; a mail not sent uses the standard wording.
  const edited = (body.followUps && typeof body.followUps === "object" ? body.followUps : {}) as Record<string, unknown>;
  const followUps: Partial<Record<"2" | "3" | "4", string>> = {};
  for (const k of ["2", "3", "4"] as const) {
    const v = edited[k];
    if (v === undefined) continue;
    if (typeof v !== "string" || !v.trim()) {
      return NextResponse.json({ error: `Mail ${k} cannot be empty.` }, { status: 400 });
    }
    if (v.length > MAX_BODY) {
      return NextResponse.json({ error: `Mail ${k} is too long.` }, { status: 400 });
    }
    followUps[k] = v.trim();
  }

  // Test mode is exempt: that mail goes only to the test address, so a draft can be
  // tried before every link exists. A real sequence must have every link filled in, in
  // all four mails, because the cron sends mails 2 to 4 exactly as saved here.
  if (!process.env.PUBLICATION_EMAIL_TEST_TO?.trim() && hasPlaceholder(text)) {
    return NextResponse.json(
      { error: "Replace the [bracketed link placeholders] before sending." },
      { status: 400 }
    );
  }

  if (process.env.PUBLICATION_EMAILS_ENABLED !== "true") {
    return NextResponse.json(
      { error: "Publication mails are switched off (PUBLICATION_EMAILS_ENABLED is not true)." },
      { status: 503 }
    );
  }

  // Checked before anything is sent: a bad schedule must not be found out after mail 1 is out.
  let delays;
  try {
    delays = parseFollowupDelays(process.env.PUBLICATION_FOLLOWUP_DELAY);
  } catch (err) {
    if (err instanceof FollowupDelayError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    throw err;
  }

  try {
    const pub = await getPublication(id);
    if (!pub) return NextResponse.json({ error: "Publication not found." }, { status: 404 });

    const testTo = process.env.PUBLICATION_EMAIL_TEST_TO?.trim() || null;
    // The mail says the paper is published, so it only goes for published papers.
    // Test mode is exempt, so a test row does not need to be one.
    if (!testTo && pub.status !== "Paper Published") {
      return NextResponse.json(
        { error: "This paper is not marked Paper Published yet, so it is not mailed." },
        { status: 422 }
      );
    }
    const recipients = testTo ? parseRecipients(testTo) : parseRecipients(pub.counselorEmail);
    if (recipients.length === 0) {
      return NextResponse.json(
        { error: "This student has no usable school counselor email." },
        { status: 422 }
      );
    }

    if (await isUnsubscribed(recipients.join(","))) {
      return NextResponse.json(
        { error: "This counselor is on the Unsubscribe list." },
        { status: 422 }
      );
    }
    if (await hasBounced(recipients.join(", "), id, !!testTo)) {
      return NextResponse.json(
        { error: "This address bounced on another paper, so it is not mailed." },
        { status: 422 }
      );
    }

    const mailBodies: Record<string, string> = { "1": text };
    for (const n of [2, 3, 4] as const) {
      mailBodies[String(n)] =
        followUps[String(n) as "2" | "3" | "4"] ??
        buildFollowUp(n, {
          sender: pub.sender,
          studentName: pub.studentName,
          counselorName: pub.counselorName,
          paperUrl: pub.url,
          country: pub.country,
        }).body;
    }
    if (!testTo && Object.values(mailBodies).some(hasPlaceholder)) {
      return NextResponse.json(
        { error: "Replace the [bracketed link placeholders] in all four mails before sending." },
        { status: 400 }
      );
    }

    // Claim the paper BEFORE sending. The database allows one claim per paper across
    // every server instance, so two people pressing Send together cannot both send.
    const startedBy = req.cookies.get("team_auth")?.value?.trim() || "Admin";
    const reserved = await reserveOutreach({
      paperId: id,
      sender: pub.sender,
      toEmail: recipients.join(", "),
      counselorName: pub.counselorName,
      studentName: pub.studentName,
      paperUrl: pub.url,
      firstSubject: subject,
      startedBy,
      isTest: !!testTo,
      mailBodies,
    });
    if (!reserved) {
      return NextResponse.json(
        { error: "A mail has already been started for this paper." },
        { status: 409 }
      );
    }

    let sent;
    try {
      sent = await sendEmail(
        { to: recipients.join(", "), subject: testTo ? `[TEST] ${subject}` : subject, body: markersToPlain(text), html: textToHtml(text) },
        publicationGmailConfig(pub.sender)
      );
    } catch (err) {
      // Nothing went out: free the paper so it can be tried again.
      await releaseReservation(id).catch((e) => console.error("[publications] release failed:", e));
      throw err;
    }

    // Mail 1 is out. Make the row an Active sequence, which also schedules mail 2. If that
    // cannot be done the row stays reserved, which blocks a second mail 1.
    let outreach = null;
    if (!sent.threadId) {
      await noteSentWithoutThread(id).catch((e) => console.error("[publications] note failed:", e));
    } else {
      try {
        outreach = await activateOutreach(id, sent.threadId, sent.messageId, nextSendAfter(1, new Date(), delays)!);
      } catch (err) {
        console.error("[publications] mail 1 sent but the sequence was not activated:", err);
      }
    }
    return NextResponse.json({
      ok: true,
      to: recipients,
      from: pub.sender,
      test: !!testTo,
      outreach,
      warning: outreach
        ? undefined
        : "The mail was sent, but its follow-up sequence could not be started. Do not send it again; check Gmail.",
    });
  } catch (err) {
    console.error("[publications] mail failed:", err);
    return NextResponse.json({ error: "Could not send the mail." }, { status: 500 });
  }
}
