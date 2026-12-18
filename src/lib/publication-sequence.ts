import type { ThreadMessage } from "./gmail";

/**
 * When each follow-up goes out, and how a thread is read for a reply.
 * Pure: no database or Gmail calls, so it can be tested alone.
 */

/**
 * How long to wait AFTER each mail before the next one, set in the environment so
 * testing and production can differ without a code change:
 *
 *   PUBLICATION_FOLLOWUP_DELAY=3d          production: 3 days after every mail
 *   PUBLICATION_FOLLOWUP_DELAY=2m          testing: 2 minutes after every mail
 *   PUBLICATION_FOLLOWUP_DELAY=3d,4d,5d    a different wait after mail 1, 2 and 3
 *
 * Units: m (minutes), h (hours), d (days). Unset means 3d.
 *
 * Days are calendar days, and a due date that lands on a Saturday or Sunday moves
 * to the Monday. Minutes and hours are exact and ignore weekends, so a test can
 * run on any day. The daily cron likewise skips weekends only when the delay is
 * in days.
 */
export const DEFAULT_FOLLOWUP_DELAY = "3d";

export interface FollowupDelay {
  amount: number;
  unit: "m" | "h" | "d";
}

export class FollowupDelayError extends Error {}

const DELAY_PATTERN = /^(\d{1,4})\s*(m|min|h|d)$/i;

/** The wait after mail 1, mail 2 and mail 3. Throws FollowupDelayError when the setting is not valid. */
export function parseFollowupDelays(raw: string | undefined | null): FollowupDelay[] {
  const parts = (raw?.trim() || DEFAULT_FOLLOWUP_DELAY).split(",").map((p) => p.trim());
  const delays = parts.map((p) => {
    const m = DELAY_PATTERN.exec(p);
    const amount = m ? Number(m[1]) : 0;
    if (!m || amount < 1) {
      throw new FollowupDelayError(
        `PUBLICATION_FOLLOWUP_DELAY has "${p}", which is not valid. Use a number and m, h or d, e.g. 2m or 3d.`
      );
    }
    const unit = m[2].toLowerCase() === "min" ? "m" : (m[2].toLowerCase() as "m" | "h" | "d");
    return { amount, unit };
  });
  if (delays.length === 1) return [delays[0], delays[0], delays[0]];
  if (delays.length === 3) return delays;
  throw new FollowupDelayError(
    "PUBLICATION_FOLLOWUP_DELAY must be one value (used after every mail) or three, one per follow-up."
  );
}

/** True when the schedule is in days, so weekends are skipped. */
export function skipsWeekends(delays: FollowupDelay[]): boolean {
  return delays.some((d) => d.unit === "d");
}

export const TOTAL_MAILS = 4;

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** True on Monday to Friday, in IST. Follow-ups are never sent on a Saturday or Sunday. */
export function isBusinessDay(at: Date): boolean {
  const day = new Date(at.getTime() + IST_OFFSET_MS).getUTCDay();
  return day !== 0 && day !== 6;
}

/**
 * Adds calendar days, then moves a Saturday or Sunday (in IST) on to the Monday,
 * keeping the time of day. So Thursday + 3 days is Sunday, which becomes Monday.
 */
export function addDaysSkippingWeekend(from: Date, days: number): Date {
  let ist = new Date(from.getTime() + IST_OFFSET_MS + days * 24 * 60 * 60 * 1000);
  const day = ist.getUTCDay();
  if (day === 6) ist = new Date(ist.getTime() + 2 * 24 * 60 * 60 * 1000);
  else if (day === 0) ist = new Date(ist.getTime() + 24 * 60 * 60 * 1000);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

/** 00:00 IST on the day `at` falls in. */
function startOfIstDay(at: Date): Date {
  const ist = new Date(at.getTime() + IST_OFFSET_MS);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - IST_OFFSET_MS);
}

/** When the mail after `sentStep` is due, or null once all mails have gone. */
export function nextSendAfter(sentStep: number, from: Date, delays: FollowupDelay[]): Date | null {
  if (sentStep < 1 || sentStep >= TOTAL_MAILS) return null;
  const { amount, unit } = delays[sentStep - 1];
  // A schedule in days is due at the START of that day (IST). The daily cron runs at
  // 9 AM, so a mail sent on Thursday afternoon goes out on the day it is due, not a
  // day later because its due time of day had not come yet.
  if (unit === "d") return startOfIstDay(addDaysSkippingWeekend(from, amount));
  return new Date(from.getTime() + amount * (unit === "h" ? 60 : 1) * 60 * 1000);
}

/** "Amna Khan <amna@x.org>" -> "amna@x.org" (lower case). */
export function extractAddress(header: string): string {
  const angle = /<([^>]+)>/.exec(header);
  return (angle ? angle[1] : header).trim().toLowerCase();
}

export type ThreadVerdict = "replied" | "bounced" | "none";

const BOUNCE_SENDER = /^(mailer-daemon|postmaster)@/i;
/** "Delivery Status Notification (Delay)": the mail is still being tried, so it is not a bounce. */
const DELAY_NOTICE = /\bdelay(ed)?\b/i;

/**
 * Reads a thread for what happened since mail 1. A message this inbox sent
 * (labelled SENT, or from the sender's own address) is ours; anything else is
 * either a delivery failure (bounced) or a reply (replied), including an
 * out-of-office auto reply, which also stops the sequence.
 *
 * Ownership goes by the SENT label first because the FROM address in the
 * settings can differ from the Gmail account that actually sent (an alias, a
 * wrong address): comparing addresses alone would count our own mail as a reply.
 */
export function classifyThread(messages: ThreadMessage[], senderFrom: string): ThreadVerdict {
  const own = extractAddress(senderFrom);
  const others = messages
    .filter((m) => !m.labelIds.includes("SENT"))
    .map((m) => ({ address: extractAddress(m.from), subject: m.subject ?? "" }))
    .filter((o) => o.address && o.address !== own)
    // A delay notice is neither a reply nor a bounce; the mail may still arrive.
    .filter((o) => !(BOUNCE_SENDER.test(o.address) && DELAY_NOTICE.test(o.subject)));
  if (others.some((o) => BOUNCE_SENDER.test(o.address))) return "bounced";
  return others.length > 0 ? "replied" : "none";
}

/** How many mails in the thread this inbox sent (the ones labelled SENT). */
export function countOwnMessages(messages: ThreadMessage[]): number {
  return messages.filter((m) => m.labelIds.includes("SENT")).length;
}
