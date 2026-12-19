// School Counselor Outreach: sends the three-email sequence from Nicki's or
// Muskaan's Gmail and stops it when the school counselor answers.
//
// Two ways in, both POST with the x-outreach-secret header:
//   { programId }  the portal's Send. Email 1 goes out while the admin waits,
//                  and the answer says whether it was sent.
//   {}             pg_cron, every 15 minutes (scripts/school-outreach-sequence.sql).
//                  Emails 2 and 3, reply checks. Answers 202 at once and works
//                  in the background. Never sends Email 1.
// Setup: README.md.
//
// Secrets: OUTREACH_FUNCTION_SECRET, OUTREACH_GMAIL_CLIENT_ID,
// OUTREACH_GMAIL_CLIENT_SECRET, OUTREACH_{NICKI,MUSKAAN}_REFRESH_TOKEN,
// OUTREACH_{NICKI,MUSKAAN}_FROM. SUPABASE_DB_URL is provided by Supabase.

import postgres from "npm:postgres@3.4.5";
import { defaultContent, parseContent, mailHtml, rawEmail, SENDERS, type Assignee, type EmailContent } from "./email.ts";
import { Gmail, GmailError } from "./gmail.ts";
import { decide, nextSendAt } from "./sequence.ts";

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void };

const BATCH_SIZE = 25; // leads per run; the rest wait for the next run
const TIME_BUDGET_MS = 120_000; // stop starting new leads after this
const MAX_ATTEMPTS = 3; // failures in a row before a lead is Failed
const HOUR_MS = 3_600_000;

const env = (name: string) => Deno.env.get(name)?.trim() ?? "";
// prepare: false because the Supabase pooler runs in transaction mode.
const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 2 });

interface Lead {
  id: string;
  program_id: string;
  assigned_to: Assignee;
  poc_name: string;
  poc_email: string;
  student_name: string;
  student_grade: string;
  school_name: string;
  /** The emails as approved at Send; null on rows queued before they were saved. */
  email_content: unknown;
  thread_id: string | null;
  sent_at: Date;
  attempts: number;
}

/** Columns to set; outreach_status only applies while the lead is still In Progress. */
type Update = Record<string, string | number | Date | null>;

interface Inbox {
  gmail: Gmail;
  from: string;
}

function inboxFor(assignee: Assignee): Inbox | null {
  const prefix = `OUTREACH_${assignee.toUpperCase()}`;
  const clientId = env("OUTREACH_GMAIL_CLIENT_ID");
  const clientSecret = env("OUTREACH_GMAIL_CLIENT_SECRET");
  const refreshToken = env(`${prefix}_REFRESH_TOKEN`);
  const from = env(`${prefix}_FROM`);
  if (!clientId || !clientSecret || !refreshToken || !from) return null;
  return { gmail: new Gmail(assignee, { clientId, clientSecret, refreshToken }), from };
}

// ------------------------------------------------------------------ database

const LEAD_COLUMNS = sql`id, program_id, assigned_to, poc_name, poc_email,
  coalesce(student_name, '') AS student_name, coalesce(student_grade, '') AS student_grade,
  coalesce(school_name, '') AS school_name, email_content, thread_id, sent_at, attempts`;

/**
 * Takes due follow-ups, marking them, so overlapping runs never take one twice.
 * Only leads with a thread: Email 1 is sent by the portal's Send, never here.
 */
function claimDueLeads(): Promise<Lead[]> {
  return sql<Lead[]>`
    UPDATE school_counselor_outreach SET processing_at = now()
    WHERE id IN (
      SELECT id FROM school_counselor_outreach
      WHERE outreach_status = 'In Progress' AND thread_id IS NOT NULL AND next_check_at <= now()
        AND (processing_at IS NULL OR processing_at < now() - interval '15 minutes')
      ORDER BY next_check_at
      LIMIT ${BATCH_SIZE}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING ${LEAD_COLUMNS}`;
}

/** Takes the lead the portal just queued, if it is still waiting for Email 1. */
async function claimNewLead(programId: string): Promise<Lead | undefined> {
  const [lead] = await sql<Lead[]>`
    UPDATE school_counselor_outreach SET processing_at = now()
    WHERE program_id = ${programId} AND outreach_status = 'In Progress'
      AND thread_id IS NULL AND processing_at IS NULL
    RETURNING ${LEAD_COLUMNS}`;
  return lead;
}

async function save(id: string, { outreach_status, ...fields }: Update): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`UPDATE school_counselor_outreach SET ${tx(fields)}, processing_at = NULL WHERE id = ${id}`;
    if (outreach_status) {
      // A Stop clicked in the portal meanwhile wins.
      await tx`UPDATE school_counselor_outreach SET outreach_status = ${outreach_status}, status_updated_at = now()
               WHERE id = ${id} AND outreach_status = 'In Progress'`;
    }
  });
}

/**
 * Saving is retried on its own: an email Gmail accepted must never be lost,
 * or Email 1 would go out again. (Emails 2-3 are safe: the thread shows them.)
 */
async function saveWithRetry(lead: Lead, update: Update): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await save(lead.id, update);
      return true;
    } catch (err) {
      console.error(`[school-outreach] save ${lead.program_id} failed (try ${attempt})`, err);
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  return false;
}

// ---------------------------------------------------------------------- work

/**
 * What this lead is sent. A saved copy that cannot be read is an error, never
 * swapped for the base template: the admin approved different words.
 */
function contentFor(lead: Lead): EmailContent {
  if (lead.email_content == null) {
    const info = { studentName: lead.student_name, grade: lead.student_grade, school: lead.school_name, pocName: lead.poc_name };
    return defaultContent(SENDERS[lead.assigned_to], info);
  }
  const parsed = parseContent(lead.email_content);
  if (!parsed.ok) throw new Error(`The saved emails cannot be used: ${parsed.error}`);
  return parsed.value;
}

/** After any email goes out: look again in a day. */
function afterSend(now: Date) {
  return { attempts: 0, last_error: null, next_check_at: new Date(now.getTime() + 24 * HOUR_MS) };
}

/** A follow-up run on a lead that already has its thread (Email 1 went out). */
async function processLead(lead: Lead & { thread_id: string }, inbox: Inbox, now: Date): Promise<Update> {
  const content = contentFor(lead);
  const sent = afterSend(now);

  const thread = await inbox.gmail.thread(lead.thread_id);
  const elsewhere = await inbox.gmail.messagesFrom(lead.poc_email, lead.sent_at);
  const decision = decide(
    [...thread, ...elsewhere.filter((m) => !thread.some((t) => t.id === m.id))],
    now,
    content.gapDays
  );

  switch (decision.action) {
    case "send": {
      const raw = rawEmail({
        from: inbox.from,
        to: lead.poc_email,
        subject: `Re: ${content.subject}`,
        html: mailHtml(content.emails[decision.step - 1]),
        inReplyTo: decision.inReplyTo,
        references: decision.references,
      });
      await inbox.gmail.send(raw, lead.thread_id);
      return { ...sent, step: decision.step, next_send_at: nextSendAt(decision.step, now, content.gapDays) };
    }
    case "finish":
      return {
        outreach_status: decision.status,
        replied_at: decision.status === "Replied" ? decision.at : null,
        last_error: decision.status === "Bounced" ? "The email bounced." : null,
        next_check_at: null,
      };
    case "wait":
      return { attempts: 0, last_error: null, step: decision.step, next_send_at: decision.nextSendAt, next_check_at: decision.checkAt };
  }
}

/** A blocked inbox is not the lead's fault: wait an hour, count nothing. Anything else counts. */
function failure(lead: Lead, err: unknown, blocked: boolean, now: Date): Update {
  const last_error = (err instanceof Error ? err.message : String(err)).slice(0, 500);
  if (blocked) return { last_error, next_check_at: new Date(now.getTime() + HOUR_MS) };
  const attempts = lead.attempts + 1;
  if (attempts >= MAX_ATTEMPTS) return { attempts, last_error, next_check_at: null, outreach_status: "Failed" };
  return { attempts, last_error, next_check_at: new Date(now.getTime() + attempts * HOUR_MS) };
}

async function run(): Promise<void> {
  const started = Date.now();
  const leads = await claimDueLeads();
  const inboxes = new Map<Assignee, Inbox | null>();
  const blocked = new Map<Assignee, string>(); // inboxes that failed this run are skipped

  for (const lead of leads) {
    const now = new Date();
    if (Date.now() - started > TIME_BUDGET_MS) {
      await sql`UPDATE school_counselor_outreach SET processing_at = NULL WHERE id = ${lead.id}`; // for the next run
      continue;
    }
    if (!inboxes.has(lead.assigned_to)) inboxes.set(lead.assigned_to, inboxFor(lead.assigned_to));
    const inbox = inboxes.get(lead.assigned_to);
    const problem =
      blocked.get(lead.assigned_to) ??
      (!inbox ? `${lead.assigned_to}'s Gmail is not set up.` : null);

    let update: Update;
    if (problem) {
      update = failure(lead, problem, true, now);
    } else {
      try {
        update = await processLead(lead as Lead & { thread_id: string }, inbox!, now);
      } catch (err) {
        console.error(`[school-outreach] ${lead.program_id}`, err);
        const isBlocked = err instanceof GmailError && err.blocked;
        if (isBlocked) blocked.set(lead.assigned_to, (err as Error).message);
        update = failure(lead, err, isBlocked, now);
      }
    }
    await saveWithRetry(lead, update);
  }
  console.log(`[school-outreach] processed ${leads.length} leads`);
}

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided || !expected || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < provided.length; i++) diff |= provided.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

// ------------------------------------------------------------------- Email 1

type FirstResult =
  | { status: "sent" }
  | { status: "not_sent"; error: string } // nothing went out; the row is deleted, so Send can be tried again
  | { status: "unknown"; error: string }; // it may have gone out; the row stays

/** Sends Email 1 for the lead the portal just queued, while the admin waits. */
async function sendFirst(programId: string): Promise<FirstResult> {
  const lead = await claimNewLead(programId);
  if (!lead) return { status: "unknown", error: "This lead is not waiting for Email 1." };

  const notSent = async (error: string): Promise<FirstResult> => {
    await sql`DELETE FROM school_counselor_outreach WHERE id = ${lead.id} AND thread_id IS NULL`;
    return { status: "not_sent", error };
  };

  const inbox = inboxFor(lead.assigned_to);
  if (!inbox) return notSent(`${lead.assigned_to}'s Gmail is not set up.`);
  const now = new Date();
  let threadId: string;
  let content: EmailContent;
  try {
    content = contentFor(lead);
    const raw = rawEmail({ from: inbox.from, to: lead.poc_email, subject: content.subject, html: mailHtml(content.emails[0]) });
    threadId = await inbox.gmail.send(raw);
  } catch (err) {
    console.error(`[school-outreach] Email 1 ${lead.program_id}`, err);
    const message = err instanceof Error ? err.message : String(err);
    if (!(err instanceof GmailError && err.uncertain)) return notSent(message);
    const error = `Email 1 may have gone out (${message}). Check ${lead.assigned_to}'s Sent folder.`;
    await saveWithRetry(lead, { outreach_status: "Failed", last_error: error.slice(0, 500), next_check_at: null });
    return { status: "unknown", error };
  }

  const saved = await saveWithRetry(lead, { ...afterSend(now), thread_id: threadId, step: 1, next_send_at: nextSendAt(1, now, content.gapDays) });
  if (!saved) return { status: "unknown", error: "Email 1 was sent, but saving it failed. The follow-ups will not go out." };
  return { status: "sent" };
}

// --------------------------------------------------------------------- serve

Deno.serve(async (req) => {
  if (req.method !== "POST" || !secretMatches(req.headers.get("x-outreach-secret"), env("OUTREACH_FUNCTION_SECRET"))) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const payload = await req.json().catch(() => ({}));
  const programId = typeof payload?.programId === "string" ? payload.programId : "";

  if (programId) {
    const result = await sendFirst(programId).catch((err): FirstResult => {
      console.error(`[school-outreach] Email 1 ${programId} failed`, err);
      return { status: "unknown", error: "Something went wrong while sending Email 1." };
    });
    return Response.json(result, { status: result.status === "sent" ? 200 : 502 });
  }

  EdgeRuntime.waitUntil(run().catch((err) => console.error("[school-outreach] run failed", err)));
  return Response.json({ accepted: true }, { status: 202 });
});
