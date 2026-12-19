"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  CONTENT_LIMITS,
  parseContent,
  type EmailContent,
} from "../../../../../supabase/functions/school-outreach/email";
import { priorOutreachLines, type PriorOutreach } from "@/lib/school-outreach-rules";
import RichEmailEditor from "./RichEmailEditor";

const INPUT =
  "w-full px-3 py-2 text-sm rounded-lg border border-gray-200 bg-white text-rise-black focus:border-rise-green focus:outline-none disabled:bg-gray-50 disabled:text-rise-brown";
const BUTTON =
  "px-4 py-2 text-sm font-medium rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed";

/** When email number `index` (0 to 2) goes out, in words. */
function timing(index: number, gapDays: EmailContent["gapDays"]): string {
  if (index === 0) return "Sends now";
  const days = gapDays[index - 1];
  if (Number.isNaN(days)) return "Set the days";
  return `${days} business day${days === 1 ? "" : "s"} after Email ${index}`;
}

/** Whether this email, its subject or its timing differs from the base template. */
function isEdited(index: number, content: EmailContent, base: EmailContent): boolean {
  if (content.emails[index] !== base.emails[index]) return true;
  return index === 0
    ? content.subject !== base.subject
    : !Object.is(content.gapDays[index - 1], base.gapDays[index - 1]);
}

/** Whether this email is what stops Send from being clicked. */
function hasProblem(index: number, content: EmailContent, base: EmailContent): boolean {
  // The other two emails are swapped for good ones, so only this one is judged.
  const only: EmailContent = {
    subject: index === 0 ? content.subject : base.subject,
    emails: [...base.emails],
    gapDays: [...base.gapDays],
  };
  only.emails[index] = content.emails[index];
  if (index > 0) only.gapDays[index - 1] = content.gapDays[index - 1];
  return !parseContent(only).ok;
}

/**
 * The last step before Send: all three emails for one student, ready to edit.
 * This is the only time they can be changed, and the popup says so.
 * A click outside does not close it, so nothing is dismissed by accident.
 */
export default function EmailReviewDialog({
  studentName,
  toName,
  toEmail,
  from,
  content,
  base,
  onChange,
  sending,
  sent,
  error,
  priorOutreach,
  onSend,
  onSendAnyway,
  onClose,
}: {
  studentName: string;
  toName: string;
  toEmail: string;
  from: string;
  content: EmailContent;
  /** The base template for this student, to mark and undo edits. */
  base: EmailContent;
  onChange: (content: EmailContent) => void;
  sending: boolean;
  /** The lead is already queued, so there is nothing left to send. */
  sent: boolean;
  error: string | null;
  /** Earlier outreach to this counselor for other students; the admin must confirm before sending again. */
  priorOutreach: PriorOutreach[] | null;
  onSend: () => void;
  onSendAnyway: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState(0);
  const checked = parseContent(content);
  const problem = checked.ok ? null : checked.error;
  const locked = sending || sent;

  // showModal keeps the keyboard inside the popup and the page behind it inert.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const setEmail = (text: string) => {
    const emails: EmailContent["emails"] = [...content.emails];
    emails[tab] = text;
    onChange({ ...content, emails });
  };

  // NaN stands for an emptied box, which parseContent refuses.
  const setGap = (days: number) => {
    const gapDays: EmailContent["gapDays"] = [...content.gapDays];
    gapDays[tab - 1] = days;
    onChange({ ...content, gapDays });
  };

  const undo = () => {
    const emails: EmailContent["emails"] = [...content.emails];
    const gapDays: EmailContent["gapDays"] = [...content.gapDays];
    emails[tab] = base.emails[tab];
    if (tab > 0) gapDays[tab - 1] = base.gapDays[tab - 1];
    onChange({ subject: tab === 0 ? base.subject : content.subject, emails, gapDays });
  };

  return createPortal(
    <dialog
      ref={ref}
      aria-labelledby="review-emails-title"
      onCancel={(e) => {
        if (sending) e.preventDefault();
      }}
      onClose={onClose}
      className="m-auto w-[min(46rem,calc(100vw-1.5rem))] h-[min(46rem,calc(100dvh-1.5rem))] max-w-none max-h-none p-0 rounded-2xl bg-white text-left whitespace-normal shadow-2xl backdrop:bg-black/40 open:flex flex-col"
    >
      <header className="flex items-start justify-between gap-4 px-6 pt-5">
        <div className="min-w-0">
          <h2 id="review-emails-title" className="text-lg font-semibold text-rise-black">
            Review emails for {studentName}
          </h2>
          <p className="mt-0.5 text-sm text-rise-brown break-words">
            To <span className="text-rise-black">{toName}</span> &lt;{toEmail}&gt; · From{" "}
            <span className="text-rise-black">{from}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={sending}
          aria-label="Close"
          className="-mr-2 px-2 text-2xl leading-none text-rise-brown hover:text-rise-black disabled:opacity-40"
        >
          ×
        </button>
      </header>

      {/* The three emails in order, each with when it goes out. */}
      <nav aria-label="Emails" className="grid grid-cols-3 gap-2 px-6 pt-4">
        {content.emails.map((_, i) => {
          const broken = hasProblem(i, content, base);
          return (
            <button
              key={i}
              type="button"
              onClick={() => setTab(i)}
              aria-current={tab === i ? "step" : undefined}
              className={`px-3 py-2 text-left rounded-lg border transition-colors ${
                tab === i ? "bg-rise-green/10" : "hover:bg-gray-50"
              } ${broken ? "border-red-400" : tab === i ? "border-rise-green" : "border-gray-200"}`}
            >
              <span className="flex flex-wrap items-center justify-between gap-x-2">
                <span className={`whitespace-nowrap text-sm font-semibold ${tab === i ? "text-rise-green" : "text-rise-black"}`}>
                  Email {i + 1}
                </span>
                {broken ? (
                  <span className="text-[11px] font-medium text-red-600">Fix</span>
                ) : isEdited(i, content, base) ? (
                  <span className="text-[11px] font-medium text-amber-700">Edited</span>
                ) : null}
              </span>
              <span className="block mt-0.5 text-xs text-rise-brown">{timing(i, content.gapDays)}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex flex-col flex-1 min-h-0 gap-3 px-6 py-4 overflow-y-auto">
        {tab > 0 && (
          <label className="flex flex-wrap items-center gap-2 text-sm text-rise-brown">
            Send
            <input
              type="number"
              min={CONTENT_LIMITS.minGapDays}
              max={CONTENT_LIMITS.maxGapDays}
              value={Number.isNaN(content.gapDays[tab - 1]) ? "" : content.gapDays[tab - 1]}
              onChange={(e) => setGap(e.target.value === "" ? NaN : Number(e.target.value))}
              disabled={locked}
              className="w-16 px-2 py-1 text-sm rounded-lg border border-gray-200 text-rise-black focus:border-rise-green focus:outline-none"
            />
            business days after Email {tab}, if they have not replied.
          </label>
        )}

        <div className="flex items-center gap-3">
          <label htmlFor="review-subject" className="w-16 shrink-0 text-sm text-rise-brown">
            Subject
          </label>
          {tab === 0 ? (
            <input
              id="review-subject"
              type="text"
              value={content.subject}
              maxLength={CONTENT_LIMITS.subject}
              onChange={(e) => onChange({ ...content, subject: e.target.value })}
              disabled={locked}
              className={INPUT}
            />
          ) : (
            // A follow-up keeps Email 1's subject so it stays in the same thread.
            <p id="review-subject" className="min-w-0 text-sm text-rise-brown break-words">
              Re: {content.subject}
              <span className="block text-xs text-rise-brown/70">Change it in Email 1.</span>
            </p>
          )}
        </div>

        <div className="flex flex-col flex-1 min-h-72">
          <span className="mb-1.5 text-sm text-rise-brown">Message</span>
          {/* One editor per email, so each keeps its own undo history. */}
          <RichEmailEditor key={tab} value={content.emails[tab]} onChange={setEmail} disabled={locked} />
        </div>

        {isEdited(tab, content, base) && !locked && (
          <button
            type="button"
            onClick={undo}
            className="self-start text-xs font-medium text-rise-brown underline hover:text-rise-black"
          >
            Undo my changes to Email {tab + 1}
          </button>
        )}
      </div>

      <footer className="px-6 py-4 border-t border-gray-100">
        {priorOutreach && priorOutreach.length > 0 && (
          <div role="alert" className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <p className="font-semibold">This counselor has already been contacted</p>
            <p className="mt-0.5">{toEmail} was emailed through this outreach for:</p>
            <ul className="mt-1 list-disc pl-5">
              {priorOutreachLines(priorOutreach).map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
            <p className="mt-2">Sending now starts another 3-email sequence to the same person.</p>
            <div className="mt-3 flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={sending}
                className={`${BUTTON} bg-white text-rise-brown border border-amber-300 hover:bg-amber-100`}
              >
                Don&apos;t send
              </button>
              <button
                type="button"
                onClick={onSendAnyway}
                disabled={locked || problem !== null}
                className={`${BUTTON} bg-amber-600 text-white hover:bg-amber-700`}
              >
                {sending ? "Sending…" : "Send anyway"}
              </button>
            </div>
          </div>
        )}
        {(error ?? problem) && (
          <p role="alert" className="mb-2 text-sm text-red-600">
            {error ?? problem}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex-1 min-w-56 text-xs text-amber-800">
            <strong>You can only edit these emails now.</strong> After sending, Emails 2 and 3 are locked. You can
            still stop them.
          </p>
          <div className="flex gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className={`${BUTTON} bg-gray-100 text-rise-brown hover:bg-gray-200`}
            >
              {sent ? "Close" : "Cancel"}
            </button>
            <button
              type="button"
              onClick={onSend}
              disabled={locked || problem !== null || (priorOutreach?.length ?? 0) > 0}
              className={`${BUTTON} bg-rise-green text-white hover:bg-rise-green/90`}
            >
              {sending ? "Sending…" : "Send Email 1 now"}
            </button>
          </div>
        </div>
      </footer>
    </dialog>,
    document.body
  );
}
