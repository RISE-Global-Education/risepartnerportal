import { getThreadMessages, publicationGmailConfig, sendEmail } from "./gmail";
import {
  buildFollowUp,
  followUpSubject,
  hasPlaceholder,
} from "./publication-email-content";
import {
  claimDue,
  endOutreach,
  hasBounced,
  hasRepliedElsewhere,
  isStillActive,
  isUnsubscribed,
  recordSent,
  releaseClaim,
} from "./publication-outreach";
import { markersToPlain, textToHtml } from "./email-html";
import {
  classifyThread,
  countOwnMessages,
  isBusinessDay,
  nextSendAfter,
  parseFollowupDelays,
  skipsWeekends,
} from "./publication-sequence";

export interface FollowupRunResult {
  enabled: boolean;
  /** True when the run did nothing because it is a Saturday or Sunday (IST). */
  weekend: boolean;
  sent: number;
  replied: number;
  bounced: number;
  stopped: number; // counselor on the Unsubscribe list
  skipped: number; // held back: link placeholder, test-mode mismatch, or one mail per counselor per run
  failed: number;
}

const BATCH = 50;

/**
 * Sends the next mail of every sequence that is due. Run once a day by pg_cron.
 *
 * Safeguards, because this sends real email to real people:
 * - Off unless PUBLICATION_EMAILS_ENABLED is exactly "true".
 * - With a delay in days (production), does nothing on a Saturday or Sunday (IST).
 * - Before every mail the thread is read. A reply ends the sequence, a bounce
 *   ends it, and if the thread cannot be read (for example a token without a
 *   read scope) NOTHING is sent: not being able to tell is never "no reply".
 * - Counselors on the Unsubscribe list are stopped, not mailed.
 * - A real mail that still holds a [link placeholder] is not sent; the row is left
 *   as it is and tried again on the next run. (Test mail is exempt.)
 * - While PUBLICATION_EMAIL_TEST_TO is set, only test sequences are touched: a
 *   real sequence is never sent, so nothing can reach a real counselor by accident.
 * - A counselor who has several papers gets at most one follow-up per run, and
 *   none once they replied or bounced on any of them. (Test sequences all share the
 *   one test address, so these two rules leave them alone.)
 * - Before sending mail N the thread must hold exactly the mails recorded. More
 *   means mail N (or another) already went out and was not recorded (a crash, a
 *   database error), so nothing is sent and the sequence stops for a person to check.
 *   That is what prevents a duplicate follow-up.
 * - A sequence stopped after it was claimed is checked again right before sending.
 * - Rows are claimed first, so overlapping runs cannot send the same mail twice.
 */
export async function runPublicationFollowups(now: Date = new Date()): Promise<FollowupRunResult> {
  const result: FollowupRunResult = {
    enabled: false, weekend: false, sent: 0, replied: 0, bounced: 0, stopped: 0, skipped: 0, failed: 0,
  };
  if (process.env.PUBLICATION_EMAILS_ENABLED !== "true") return result;
  result.enabled = true;

  // A bad PUBLICATION_FOLLOWUP_DELAY stops the run before anything is sent.
  const delays = parseFollowupDelays(process.env.PUBLICATION_FOLLOWUP_DELAY);

  // With a schedule in days, mails go out on business days only: anything that
  // falls due over a weekend waits for Monday. A test schedule in minutes or hours
  // runs any day.
  if (skipsWeekends(delays) && !isBusinessDay(now)) {
    result.weekend = true;
    return result;
  }

  const testMode = !!process.env.PUBLICATION_EMAIL_TEST_TO?.trim();
  const mailedThisRun = new Set<string>();

  for (const row of await claimDue(BATCH)) {
    let mailSent = false;
    const step = (row.step + 1) as 2 | 3 | 4;
    try {
      // With test mode on, a real sequence waits untouched (see above).
      if (testMode && !row.isTest) {
        await releaseClaim(row.id);
        result.skipped += 1;
        continue;
      }
      // One mail per counselor per run, even if several papers are due.
      const recipientKey = row.toEmail.toLowerCase();
      if (!row.isTest && mailedThisRun.has(recipientKey)) {
        await releaseClaim(row.id);
        result.skipped += 1;
        continue;
      }

      if (await isUnsubscribed(row.toEmail)) {
        await endOutreach(row.id, "Stopped", "Unsubscribed");
        result.stopped += 1;
        continue;
      }

      if (!row.isTest) {
        if (await hasRepliedElsewhere(row.toEmail, row.paperId, false)) {
          await endOutreach(row.id, "Replied", "Counselor replied on another paper");
          result.replied += 1;
          continue;
        }
        if (await hasBounced(row.toEmail, row.paperId, false)) {
          await endOutreach(row.id, "Bounced", "This address bounced on another paper");
          result.bounced += 1;
          continue;
        }
      }

      const config = publicationGmailConfig(row.sender);

      const thread = await getThreadMessages(config, row.threadId);
      const verdict = classifyThread(thread, config.from);
      if (verdict === "replied") {
        await endOutreach(row.id, "Replied", "Counselor replied");
        result.replied += 1;
        continue;
      }
      if (verdict === "bounced") {
        await endOutreach(row.id, "Bounced", "Email bounced");
        result.bounced += 1;
        continue;
      }

      // More of our mails in the thread than recorded: this mail (or another) already
      // went out and its record was lost. Never send on top of that.
      if (countOwnMessages(thread) > row.step) {
        await endOutreach(
          row.id,
          "Stopped",
          `The Gmail thread already holds more mails than recorded (mail ${step} may have been sent). Check Gmail.`
        );
        result.stopped += 1;
        continue;
      }

      // The mail as the team saved it in the popup; the standard wording only when none was saved.
      const saved = row.mailBodies?.[String(step)]?.trim();
      const draft = saved
        ? { body: saved }
        : buildFollowUp(step, {
            sender: row.sender,
            studentName: row.studentName,
            counselorName: row.counselorName,
            paperUrl: row.paperUrl,
          });
      // A real mail never goes out with a [placeholder] link. A test mail does (it goes
      // only to the test address), so a whole sequence can be tried before every link exists.
      if (!row.isTest && hasPlaceholder(draft.body)) {
        console.warn(`[Publications] Mail ${step} for ${row.paperId} held: a link is still a placeholder.`);
        await releaseClaim(row.id);
        result.skipped += 1;
        continue;
      }

      // A Stop pressed since the claim must win: look once more right before sending.
      if (!(await isStillActive(row.id))) {
        result.skipped += 1;
        continue;
      }

      // The subject is built from what mail 1 was actually sent with, so the follow-up
      // matches it and Gmail keeps the thread: "[TEST] X" becomes "Re: [TEST] X".
      const firstSent = row.isTest ? `[TEST] ${row.firstSubject}` : row.firstSubject;
      const sent = await sendEmail(
        {
          to: row.toEmail,
          subject: followUpSubject(firstSent),
          body: markersToPlain(draft.body),
          html: textToHtml(draft.body),
          threadId: row.threadId,
          inReplyTo: row.firstMessageId ?? undefined,
        },
        config
      );
      mailSent = true;
      if (!row.isTest) mailedThisRun.add(recipientKey);

      const next = nextSendAfter(step, now, delays);
      if (!(await recordSent(row.id, step, sent.messageId, next))) {
        console.warn(`[Publications] Mail ${step} for ${row.paperId} sent, but the row had already moved on.`);
      }
      result.sent += 1;
    } catch (err) {
      result.failed += 1;
      if (mailSent) {
        // The mail left but the row could not be updated. Stop the sequence so it can
        // never be sent again on its own; a person checks the Gmail thread.
        console.error(`[Publications] Mail ${step} sent for ${row.paperId} but the row was not updated:`, err);
        await endOutreach(
          row.id,
          "Stopped",
          `Mail ${step} was sent but could not be recorded. Check the Gmail thread.`
        ).catch(() => undefined);
      } else {
        console.error(`[Publications] Follow-up for ${row.paperId} failed:`, err);
        await releaseClaim(row.id).catch(() => undefined);
      }
    }
  }
  return result;
}
