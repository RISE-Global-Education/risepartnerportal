import { mutate } from "./lms-db";
import type { Sender } from "./publication-email-content";

/**
 * The publication_outreach table (scripts/create-publication-outreach.sql):
 * one row per paper whose school counselor is being mailed. Server-only.
 *
 * Every read here is deliberately uncached (mutate(), not query()), like the
 * Unsubscribe list: a sequence's state changes under us as the cron runs, and
 * a row must show the moment its mail goes out.
 *
 * Authorization is the caller's job (routes check the cookies, the cron checks
 * its secret).
 */

export type OutreachStatus = "Active" | "Replied" | "Bounced" | "Stopped" | "Completed";

/** What the Publications list needs to show; no addresses or Gmail ids. */
export interface OutreachSummary {
  status: OutreachStatus;
  /** Mails sent so far, 1 to 4. */
  step: number;
  /** ISO time the next mail is due; null unless Active. */
  nextSendAt: string | null;
  stoppedReason: string | null;
  isTest: boolean;
}

/** A sequence as the cron works on it. */
export interface OutreachRow {
  id: string;
  paperId: string;
  sender: Sender;
  toEmail: string;
  counselorName: string | null;
  studentName: string;
  paperUrl: string;
  firstSubject: string;
  threadId: string;
  firstMessageId: string | null;
  step: number;
  isTest: boolean;
  /** The edited text of each mail by number ("1" to "4"); a mail with no entry uses the standard wording. */
  mailBodies: Record<string, string>;
}

/** A claim older than this is a run that died; its row may be claimed again. */
const STALE_CLAIM_HOURS = 6;

const SUMMARY_SELECT = `status, step, next_send_at, stopped_reason, is_test`;

interface SummaryDbRow {
  paper_id?: string;
  status: OutreachStatus;
  step: number;
  next_send_at: Date | string | null;
  stopped_reason: string | null;
  is_test: boolean;
}

function toSummary(r: SummaryDbRow): OutreachSummary {
  return {
    status: r.status,
    step: r.step,
    nextSendAt: r.next_send_at ? new Date(r.next_send_at).toISOString() : null,
    stoppedReason: r.stopped_reason,
    isTest: r.is_test,
  };
}

/** The state of every sequence, by paper id, for the Publications list. */
export async function getOutreachSummaries(): Promise<Record<string, OutreachSummary>> {
  const rows = await mutate<SummaryDbRow & { paper_id: string }>(
    `SELECT paper_id::text AS paper_id, ${SUMMARY_SELECT} FROM publication_outreach`
  );
  return Object.fromEntries(rows.map((r) => [r.paper_id, toSummary(r)]));
}

export interface ReserveOutreach {
  paperId: string;
  sender: Sender;
  toEmail: string;
  counselorName: string | null;
  studentName: string;
  paperUrl: string;
  firstSubject: string;
  startedBy: string;
  isTest: boolean;
  /** All four mails as written, keyed "1" to "4". */
  mailBodies: Record<string, string>;
}

/** The thread id a row holds from the moment mail 1 is reserved until Gmail gives the real one. */
const PENDING_THREAD = "pending";

/**
 * Claims a paper for mail 1 BEFORE it is sent. The unique paper_id makes this
 * atomic across every server instance: of two people pressing Send together,
 * exactly one gets true and the other must stop, so mail 1 can never go twice.
 * The row is a held, not-yet-Active sequence (Stopped, thread "pending"), which
 * the cron ignores. It becomes Active in activateOutreach once mail 1 is out, or
 * is deleted by releaseReservation if the send fails. If the process dies in
 * between, the row stays and blocks a resend; that is deliberate, since the mail
 * may have gone, and the row says so.
 */
export async function reserveOutreach(s: ReserveOutreach): Promise<boolean> {
  const rows = await mutate(
    `INSERT INTO publication_outreach
       (paper_id, sender, to_email, counselor_name, student_name, paper_url,
        first_subject, gmail_thread_id, step, status, next_send_at,
        stopped_reason, stopped_at, started_by, is_test, mail_bodies)
     VALUES ($1,$2,$3,$4,$5,$6,$7, '${PENDING_THREAD}', 1, 'Stopped', NULL,
        'Sending mail 1. If this stays, check Gmail before sending again.', now(), $8, $9, $10::jsonb)
     ON CONFLICT (paper_id) DO NOTHING
     RETURNING id`,
    [s.paperId, s.sender, s.toEmail, s.counselorName, s.studentName, s.paperUrl,
     s.firstSubject, s.startedBy, s.isTest, JSON.stringify(s.mailBodies)]
  );
  return rows.length > 0;
}

/** Mail 1 is out: make the reserved row an Active sequence due for mail 2. */
export async function activateOutreach(
  paperId: string,
  threadId: string,
  messageId: string | null,
  nextSendAt: Date
): Promise<OutreachSummary | null> {
  const rows = await mutate<SummaryDbRow>(
    `UPDATE publication_outreach
        SET gmail_thread_id = $2, first_message_id = $3, status = 'Active',
            next_send_at = $4, stopped_reason = NULL, stopped_at = NULL,
            sent_log = jsonb_build_array(
              jsonb_build_object('step', 1, 'at', now(), 'message_id', $3::text))
      WHERE paper_id = $1 AND gmail_thread_id = '${PENDING_THREAD}' AND status = 'Stopped'
      RETURNING ${SUMMARY_SELECT}`,
    [paperId, threadId, messageId, nextSendAt.toISOString()]
  );
  return rows[0] ? toSummary(rows[0]) : null;
}

/** The send failed: free the paper so mail 1 can be tried again. Only a still-pending reservation is removed. */
export async function releaseReservation(paperId: string): Promise<void> {
  await mutate(
    `DELETE FROM publication_outreach WHERE paper_id = $1 AND gmail_thread_id = '${PENDING_THREAD}'`,
    [paperId]
  );
}

/** Mail 1 went out but Gmail gave no thread id, so no follow-ups can be threaded. Keeps the row, blocking a resend. */
export async function noteSentWithoutThread(paperId: string): Promise<void> {
  await mutate(
    `UPDATE publication_outreach
        SET stopped_reason = 'Mail 1 was sent but Gmail gave no thread id, so there are no follow-ups. Check Gmail.'
      WHERE paper_id = $1 AND gmail_thread_id = '${PENDING_THREAD}'`,
    [paperId]
  );
}

/** Stops an Active sequence. Returns the new summary, or null if it was not Active. */
export async function stopOutreach(paperId: string, by: string): Promise<OutreachSummary | null> {
  const rows = await mutate<SummaryDbRow>(
    `UPDATE publication_outreach
        SET status = 'Stopped', next_send_at = NULL, claimed_at = NULL,
            stopped_reason = $2, stopped_at = now()
      WHERE paper_id = $1 AND status = 'Active'
      RETURNING ${SUMMARY_SELECT}`,
    [paperId, `Stopped by ${by}`]
  );
  return rows[0] ? toSummary(rows[0]) : null;
}

interface ClaimedDbRow {
  id: string;
  paper_id: string;
  sender: Sender;
  to_email: string;
  counselor_name: string | null;
  student_name: string;
  paper_url: string;
  first_subject: string;
  gmail_thread_id: string;
  first_message_id: string | null;
  step: number;
  is_test: boolean;
  mail_bodies: Record<string, string> | null;
}

/**
 * Takes the Active sequences that are due and marks them claimed, so two runs
 * overlapping can never send the same mail. SKIP LOCKED lets a second run pass
 * over rows the first already holds.
 */
export async function claimDue(limit: number): Promise<OutreachRow[]> {
  const rows = await mutate<ClaimedDbRow>(
    `UPDATE publication_outreach
        SET claimed_at = now()
      WHERE id IN (
        SELECT id FROM publication_outreach
         WHERE status = 'Active'
           AND next_send_at <= now()
           AND (claimed_at IS NULL OR claimed_at < now() - ($2 || ' hours')::interval)
         -- Rows given back untouched (held, skipped) were just updated, so they go to the
         -- back of the line and cannot starve the ones behind them.
         ORDER BY updated_at, next_send_at
         LIMIT $1
         FOR UPDATE SKIP LOCKED)
      RETURNING id::text AS id, paper_id::text AS paper_id, sender, to_email,
                counselor_name, student_name, paper_url, first_subject,
                gmail_thread_id, first_message_id, step, is_test, mail_bodies`,
    [limit, String(STALE_CLAIM_HOURS)]
  );
  return rows.map((r) => ({
    id: r.id,
    paperId: r.paper_id,
    sender: r.sender,
    toEmail: r.to_email,
    counselorName: r.counselor_name,
    studentName: r.student_name,
    paperUrl: r.paper_url,
    firstSubject: r.first_subject,
    threadId: r.gmail_thread_id,
    firstMessageId: r.first_message_id,
    step: r.step,
    isTest: r.is_test,
    mailBodies: r.mail_bodies ?? {},
  }));
}

/** What the popup shows for a sequence: the saved mails and how far it has got. */
export interface OutreachMails {
  status: OutreachStatus;
  step: number;
  firstSubject: string;
  mailBodies: Record<string, string>;
}

export async function getOutreachMails(paperId: string): Promise<OutreachMails | null> {
  const rows = await mutate<{
    status: OutreachStatus;
    step: number;
    first_subject: string;
    mail_bodies: Record<string, string> | null;
  }>(
    `SELECT status, step, first_subject, mail_bodies FROM publication_outreach
      WHERE paper_id = $1 AND gmail_thread_id <> '${PENDING_THREAD}'`,
    [paperId]
  );
  const r = rows[0];
  return r
    ? { status: r.status, step: r.step, firstSubject: r.first_subject, mailBodies: r.mail_bodies ?? {} }
    : null;
}

/**
 * Saves edits to mails 2 to 4 of an Active sequence. Only mails that have not gone out
 * are changed, decided inside the one UPDATE so an edit that arrives while the cron is
 * sending mail N can never rewrite mail N or an earlier one. Returns the saved mails,
 * or null when the sequence is not Active.
 */
export async function saveFollowUpBodies(
  paperId: string,
  bodies: Record<"2" | "3" | "4", string>
): Promise<OutreachMails | null> {
  const rows = await mutate<{
    status: OutreachStatus;
    step: number;
    first_subject: string;
    mail_bodies: Record<string, string> | null;
  }>(
    `UPDATE publication_outreach o
        SET mail_bodies = o.mail_bodies || COALESCE(
              (SELECT jsonb_object_agg(e.key, e.value)
                 FROM jsonb_each($2::jsonb) AS e(key, value)
                WHERE e.key::int > o.step), '{}'::jsonb)
      WHERE o.paper_id = $1 AND o.status = 'Active'
      RETURNING o.status, o.step, o.first_subject, o.mail_bodies`,
    [paperId, JSON.stringify(bodies)]
  );
  const r = rows[0];
  return r
    ? { status: r.status, step: r.step, firstSubject: r.first_subject, mailBodies: r.mail_bodies ?? {} }
    : null;
}

/** Gives a claimed row back untouched, so the next run tries it again. */
export async function releaseClaim(id: string): Promise<void> {
  await mutate(`UPDATE publication_outreach SET claimed_at = NULL WHERE id = $1`, [id]);
}

/**
 * Records that mail `step` went out. With no next date the sequence is over
 * and becomes Completed. Only moves a row that is still Active and still on the
 * previous step, so a stop pressed meanwhile, or a repeat, is never overwritten.
 */
export async function recordSent(
  id: string,
  step: number,
  messageId: string | null,
  nextSendAt: Date | null
): Promise<boolean> {
  const rows = await mutate(
    `UPDATE publication_outreach
        SET step = $2,
            status = CASE WHEN $4::timestamptz IS NULL THEN 'Completed' ELSE 'Active' END,
            next_send_at = $4::timestamptz,
            claimed_at = NULL,
            sent_log = sent_log || jsonb_build_array(
              jsonb_build_object('step', $2::int, 'at', now(), 'message_id', $3::text))
      WHERE id = $1 AND status = 'Active' AND step = $2 - 1
      RETURNING id`,
    [id, step, messageId, nextSendAt ? nextSendAt.toISOString() : null]
  );
  return rows.length > 0;
}

/** Ends a sequence for a reason other than finishing it. */
export async function endOutreach(
  id: string,
  status: "Replied" | "Bounced" | "Stopped",
  reason: string
): Promise<void> {
  await mutate(
    `UPDATE publication_outreach
        SET status = $2, next_send_at = NULL, claimed_at = NULL,
            stopped_reason = $3, stopped_at = now()
      WHERE id = $1 AND status = 'Active'`,
    [id, status, reason]
  );
}

/** True when the address is on the no-send (Unsubscribe) list. */
export async function isUnsubscribed(emails: string): Promise<boolean> {
  const list = emails.split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) return false;
  const rows = await mutate(
    `SELECT 1 FROM email_unsubscribes WHERE lower(email) = ANY($1::text[]) LIMIT 1`,
    [list]
  );
  return rows.length > 0;
}

/** True while the sequence is still Active (a Stop pressed after the claim ends it). */
export async function isStillActive(id: string): Promise<boolean> {
  const rows = await mutate(`SELECT 1 FROM publication_outreach WHERE id = $1 AND status = 'Active'`, [id]);
  return rows.length > 0;
}

/**
 * True when this counselor already replied on ANOTHER paper's sequence of the
 * same kind (real or test). One counselor can have several students published,
 * and a reply to any of them means they are in touch, so the rest stop.
 */
export async function hasRepliedElsewhere(
  toEmail: string,
  paperId: string,
  isTest: boolean
): Promise<boolean> {
  const rows = await mutate(
    `SELECT 1 FROM publication_outreach
      WHERE lower(to_email) = lower($1) AND paper_id <> $2 AND is_test = $3
        AND status = 'Replied' LIMIT 1`,
    [toEmail, paperId, isTest]
  );
  return rows.length > 0;
}

/**
 * True when this address already bounced on ANOTHER paper's sequence of the same
 * kind (real or test): it is not a working address, so nothing more is sent to it.
 */
export async function hasBounced(
  toEmail: string,
  paperId: string,
  isTest: boolean
): Promise<boolean> {
  const rows = await mutate(
    `SELECT 1 FROM publication_outreach
      WHERE lower(to_email) = lower($1) AND paper_id <> $2 AND is_test = $3
        AND status = 'Bounced' LIMIT 1`,
    [toEmail, paperId, isTest]
  );
  return rows.length > 0;
}
