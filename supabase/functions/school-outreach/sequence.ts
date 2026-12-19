// When the next email is due, and whether the counselor has answered.
// The Gmail thread is the source of truth: our own messages in it say how many
// emails went out and when. Pure (no Deno, no network), so Vitest covers it.

import { DEFAULT_GAP_DAYS } from "./email.ts";

export const EMAIL_COUNT = 3;
const WATCH_DAYS_AFTER_LAST = 14;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 330 * 60_000; // India has no daylight saving

export interface Mail {
  id: string;
  /** Sent from the assignee's inbox (Gmail's SENT label). */
  ours: boolean;
  /** Header names lower-cased. Bodies are never read. */
  headers: Record<string, string>;
  date: Date;
}

/** `days` working days later, same time of day; weekends judged in IST. */
export function addBusinessDays(from: Date, days: number): Date {
  let time = from.getTime();
  while (days > 0) {
    time += DAY_MS;
    const weekday = new Date(time + IST_OFFSET_MS).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days--;
  }
  return new Date(time);
}

/** When the email after `step` is due, if there is one. `gapDays` is the lead's own. */
export function nextSendAt(step: number, sentAt: Date, gapDays: readonly number[] = DEFAULT_GAP_DAYS): Date | null {
  return step < EMAIL_COUNT ? addBusinessDays(sentAt, gapDays[step - 1]) : null;
}

const isBounce = (m: Mail) => /\b(mailer-daemon|postmaster)@/i.test(m.headers["from"] ?? "");

function isAutoReply(m: Mail): boolean {
  const auto = m.headers["auto-submitted"]?.toLowerCase();
  return (
    (!!auto && auto !== "no") ||
    !!m.headers["x-autoreply"] ||
    /^\s*(automatic reply|auto[- ]?reply|out of (the )?office|auto:)/i.test(m.headers["subject"] ?? "")
  );
}

export type Decision =
  | { action: "send"; step: number; inReplyTo: string | null; references: string[] }
  | { action: "finish"; status: "Replied" | "Bounced" | "Completed"; at: Date }
  | { action: "wait"; step: number; nextSendAt: Date | null; checkAt: Date };

/**
 * What to do with a lead whose Email 1 is in `messages` (its thread, plus any
 * message from the counselor in another thread). Checks at least daily, so a
 * reply shows in the portal within a day.
 */
export function decide(
  messages: Mail[],
  now: Date,
  gapDays: readonly number[] = DEFAULT_GAP_DAYS
): Decision {
  // Bounces are picked out before auto-replies are dropped: a delivery failure
  // notice usually carries Auto-Submitted: auto-replied.
  const theirs = messages.filter((m) => !m.ours);
  const reply = theirs.find((m) => !isBounce(m) && !isAutoReply(m));
  if (reply) return { action: "finish", status: "Replied", at: reply.date };
  const bounce = theirs.find(isBounce);
  if (bounce) return { action: "finish", status: "Bounced", at: bounce.date };

  const ours = messages.filter((m) => m.ours).sort((a, b) => a.date.getTime() - b.date.getTime());
  const last = ours[ours.length - 1];
  if (!last) throw new Error("None of our emails are in the thread any more.");
  const tomorrow = new Date(now.getTime() + DAY_MS);

  if (ours.length >= EMAIL_COUNT) {
    const watchUntil = new Date(last.date.getTime() + WATCH_DAYS_AFTER_LAST * DAY_MS);
    if (watchUntil <= now) return { action: "finish", status: "Completed", at: now };
    return { action: "wait", step: ours.length, nextSendAt: null, checkAt: watchUntil < tomorrow ? watchUntil : tomorrow };
  }

  const due = nextSendAt(ours.length, last.date, gapDays)!;
  if (due <= now) {
    const ids = ours.map((m) => m.headers["message-id"]).filter((id): id is string => !!id);
    return { action: "send", step: ours.length + 1, inReplyTo: ids[ids.length - 1] ?? null, references: ids };
  }
  return { action: "wait", step: ours.length, nextSendAt: due, checkAt: due < tomorrow ? due : tomorrow };
}
