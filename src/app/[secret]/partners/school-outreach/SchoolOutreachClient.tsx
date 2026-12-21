"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Pagination from "@/components/Pagination";
import { pageCount } from "@/lib/pagination";
import type { OutreachLead } from "@/lib/school-outreach";
import EmailReviewDialog from "./EmailReviewDialog";
import { defaultContent, SENDERS, type EmailContent } from "../../../../../supabase/functions/school-outreach/email";
import {
  OUTREACH_ASSIGNEES,
  OUTREACH_EMAIL_COUNT,
  OUTREACH_STATUSES,
  POC_MAX_LENGTH,
  sendBlockReason,
  type OutreachAssignee,
  type OutreachStatus,
  type PocDetails,
  type PriorOutreach,
} from "@/lib/school-outreach-rules";

const STATUS_STYLES: Record<OutreachStatus, string> = {
  Pending: "bg-amber-100 text-amber-700",
  "In Progress": "bg-blue-100 text-blue-700",
  Replied: "bg-green-100 text-green-700",
  Completed: "bg-gray-100 text-gray-700",
  Bounced: "bg-red-100 text-red-700",
  Failed: "bg-red-100 text-red-700",
  Stopped: "bg-gray-100 text-gray-500",
};

// The same page size as the Unsubscribe List.
const PAGE_SIZE = 50;

// Every column but Student and School shrinks to its content (w-px + nowrap),
// so the spare width goes to those two, which wrap, instead of being spread
// between every column.
const TH_BASE = "px-2.5 py-3 font-medium text-rise-brown";
const TH = `${TH_BASE} whitespace-nowrap`;
// For a long header: wraps onto two lines so the column stays as narrow as its cells.
const TH_WRAP = `${TH_BASE} w-px leading-tight`;
const TD = "px-2.5 py-2.5";
const FIT = "w-px whitespace-nowrap";
const SUB = "mt-0.5 text-xs text-rise-brown/70";

const PILL = "px-3 py-1.5 text-xs font-medium rounded-lg transition-colors";
const PILL_ACTIVE = "bg-rise-green text-white";
const PILL_IDLE = "bg-gray-100 text-rise-brown hover:bg-gray-200";

const SENDING_OFF =
  "Sending is not set up yet (run scripts/school-outreach-sequence.sql and set SCHOOL_OUTREACH_FUNCTION_URL and SCHOOL_OUTREACH_FUNCTION_SECRET).";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** One line under the status: where the sequence stands. */
function progressNote(lead: OutreachLead): string | null {
  switch (lead.status) {
    case "In Progress":
      if (lead.step === 0) return "Sending Email 1";
      return lead.nextSendAt
        ? `Email ${lead.step} of ${OUTREACH_EMAIL_COUNT} · next ${formatDate(lead.nextSendAt)}`
        : `Email ${lead.step} of ${OUTREACH_EMAIL_COUNT} · watching for a reply`;
    case "Replied":
      return lead.repliedAt ? `on ${formatDate(lead.repliedAt)}` : null;
    case "Completed":
      return "No reply";
    default:
      return null;
  }
}

function FilterPills<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly T[];
  value: T | "all";
  onChange: (value: T | "all") => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-sm text-rise-brown">{label}:</span>
      <div className="flex gap-1.5">
        {(["all", ...options] as (T | "all")[]).map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            className={`${PILL} ${value === opt ? PILL_ACTIVE : PILL_IDLE}`}
          >
            {opt === "all" ? "All" : opt}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Text cut to one line at a fixed width, with the whole value on hover, so a
 * long entry cannot stretch its column (LMS fields are typed freely).
 */
function Clip({ text, width, className = "" }: { text: string; width: string; className?: string }) {
  if (!text) return null;
  return (
    <div title={text} className={`${width} truncate ${className}`}>
      {text}
    </div>
  );
}

/**
 * A yes/no question in the page, in place of the browser's own confirm box.
 * Portalled to <body> because it is opened from inside a table row.
 */
function ConfirmDialog({
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        className="w-full max-w-sm bg-white rounded-xl shadow-lg p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="text-sm text-rise-black whitespace-pre-line">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-gray-100 text-rise-brown hover:bg-gray-200 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            autoFocus
            onClick={onConfirm}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-rise-green text-white hover:bg-rise-green/90 transition-colors"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Emails edited but not sent yet, with the base template they were written from. */
interface EmailDraft {
  base: string;
  content: EmailContent;
}

/** One POC field: an input until the outreach is sent, then read-only text. */
function PocField({
  value,
  onChange,
  locked,
  placeholder,
  maxLength,
  type = "text",
  wide,
}: {
  value: string;
  onChange: (value: string) => void;
  locked: boolean;
  placeholder: string;
  maxLength: number;
  type?: "text" | "email";
  wide?: boolean;
}) {
  // Wide enough that a typical name, title ("Head of College Counselling")
  // or email shows whole; anything longer is still on hover.
  const width = wide ? "w-56" : "w-40";
  if (locked) {
    return (
      <div title={value} className={`${width} px-2.5 py-1.5 text-xs text-rise-black truncate`}>
        {value || "—"}
      </div>
    );
  }
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      maxLength={maxLength}
      aria-label={placeholder}
      className={`${width} px-2.5 py-1.5 text-xs rounded-md border border-gray-200 bg-white text-rise-black placeholder:text-rise-brown/40 focus:border-rise-green focus:outline-none`}
    />
  );
}

function LeadRow({
  lead,
  poc,
  onPocChange,
  draft,
  onDraftChange,
  sendingEnabled,
  onView,
}: {
  lead: OutreachLead;
  /** What has been typed so far; kept by the parent so filtering does not lose it. */
  poc: PocDetails;
  onPocChange: (poc: PocDetails) => void;
  /** Kept by the parent too, for the same reason. */
  draft: EmailDraft | undefined;
  onDraftChange: (draft: EmailDraft) => void;
  sendingEnabled: boolean;
  onView: () => void;
}) {
  const router = useRouter();
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  // Set as soon as the lead is queued, before the page data refreshes.
  const [sentNow, setSentNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"send" | "stop" | null>(null);
  // Earlier outreach to this counselor, shown before sending again.
  const [priorOutreach, setPriorOutreach] = useState<PriorOutreach[] | null>(null);

  const sent = lead.sentAt !== null || sentNow;
  const blocked = sendBlockReason({ ...poc, sent }) ?? (sendingEnabled ? null : SENDING_OFF);
  const baseContent = defaultContent(SENDERS[lead.assignedTo], {
    studentName: lead.studentName,
    grade: lead.grade,
    school: lead.school,
    pocName: poc.pocName,
  });
  const base = JSON.stringify(baseContent);
  // A draft is dropped if the details it was written from (the counselor's
  // name, the school) have changed since.
  const content = draft?.base === base ? draft.content : baseContent;
  const update = (field: keyof PocDetails) => (value: string) => {
    setError(null);
    setPriorOutreach(null);
    onPocChange({ ...poc, [field]: value });
  };

  // The popup stays open until Email 1 is out, so a failure does not lose the edits.
  // `confirmPriorOutreach` is set once the admin has seen the earlier outreach.
  async function send(confirmPriorOutreach = false) {
    if (blocked || sending) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/school-outreach/${encodeURIComponent(lead.id)}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...poc, content, confirmPriorOutreach }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; priorOutreach?: PriorOutreach[] };
      if (res.status === 409 && Array.isArray(data.priorOutreach) && data.priorOutreach.length > 0) {
        setPriorOutreach(data.priorOutreach);
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "Sending failed. Try again.");
        // The lead may be queued or Failed now; show what was recorded.
        router.refresh();
        return;
      }
      setPriorOutreach(null);
      setConfirming(null);
      setSentNow(true);
      router.refresh();
    } catch {
      setError("Sending failed. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  }

  async function stop() {
    setConfirming(null);
    if (stopping) return;

    setStopping(true);
    setError(null);
    try {
      const res = await fetch(`/api/school-outreach/${encodeURIComponent(lead.id)}/stop`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error ?? "Stopping failed. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setError("Stopping failed. Check your connection and try again.");
    } finally {
      setStopping(false);
    }
  }

  const note = progressNote(lead);

  return (
    <tr className="border-b border-gray-50 hover:bg-rise-cream/40 transition-colors">
      <td className={`${TD} min-w-32 font-medium text-rise-black`}>{lead.studentName}</td>
      <td className={`${TD} ${FIT} text-rise-brown`}>
        {lead.country ? <Clip text={lead.country} width="max-w-28" /> : "—"}
        <Clip text={lead.city} width="max-w-28" className={SUB} />
      </td>
      <td className={`${TD} ${FIT} text-rise-brown`}>
        {/* The header already says Grade, so "Grade 11" shows as "11". */}
        {lead.grade ? <Clip text={lead.grade.replace(/^Grade /, "")} width="max-w-16" /> : "—"}
      </td>
      <td className={`${TD} min-w-32 text-rise-brown`}>
        {lead.school ? (
          <span title={lead.school} className="line-clamp-2">
            {lead.school}
          </span>
        ) : (
          "—"
        )}
      </td>
      <td className={`${TD} ${FIT}`}>
        <PocField
          value={poc.pocName}
          onChange={update("pocName")}
          locked={sent}
          placeholder="Name"
          maxLength={POC_MAX_LENGTH.name}
        />
      </td>
      <td className={`${TD} ${FIT}`}>
        <PocField
          value={poc.pocDesignation}
          onChange={update("pocDesignation")}
          locked={sent}
          placeholder="Designation"
          maxLength={POC_MAX_LENGTH.designation}
        />
      </td>
      <td className={`${TD} ${FIT}`}>
        <PocField
          value={poc.pocEmail}
          onChange={update("pocEmail")}
          locked={sent}
          placeholder="Email"
          maxLength={POC_MAX_LENGTH.email}
          type="email"
          wide
        />
        {error && <p className="mt-1 w-56 text-xs text-red-600 whitespace-normal">{error}</p>}
      </td>
      <td className={`${TD} ${FIT}`}>
        <span className="px-2.5 py-1 text-xs bg-rise-green/10 text-rise-green rounded-md font-medium">
          {lead.assignedTo}
        </span>
      </td>
      <td className={`${TD} ${FIT}`}>
        <span
          title={lead.lastError ?? undefined}
          className={`px-2.5 py-1 text-xs font-medium rounded-md ${STATUS_STYLES[lead.status]}`}
        >
          {lead.status}
        </span>
        {note && <div className={SUB}>{note}</div>}
      </td>
      <td className={`${TD} ${FIT}`}>
        <div className="flex items-center gap-1.5">
          {lead.status === "In Progress" ? (
            <button
              type="button"
              onClick={() => setConfirming("stop")}
              disabled={stopping}
              className="px-3 py-1.5 text-xs font-medium rounded-lg bg-gray-100 text-rise-brown hover:bg-gray-200 transition-colors disabled:opacity-50"
            >
              {stopping ? "Stopping…" : "Stop"}
            </button>
          ) : sent ? (
            <span
              title={lead.sentAt ? `Sent ${formatDate(lead.sentAt)}` : "Sent"}
              className="px-3 py-1.5 text-xs font-medium text-rise-brown"
            >
              Sent
            </span>
          ) : (
            // The wrapper carries the tooltip: a disabled button shows none.
            <span title={blocked ?? undefined}>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setConfirming("send");
                }}
                disabled={blocked !== null || sending}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-rise-green text-white hover:bg-rise-green/90 transition-colors disabled:bg-gray-100 disabled:text-gray-400 disabled:cursor-not-allowed"
              >
                {sending ? "Sending…" : "Review & send"}
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={onView}
            className="px-3 py-1.5 text-xs font-medium bg-rise-green/10 text-rise-green rounded-lg hover:bg-rise-green/20 transition-colors"
          >
            View
          </button>
        </div>
        {confirming === "send" && (
          <EmailReviewDialog
            studentName={lead.studentName}
            toName={poc.pocName.trim()}
            toEmail={poc.pocEmail.trim()}
            from={lead.assignedTo}
            content={content}
            base={baseContent}
            onChange={(next) => {
              setError(null);
              onDraftChange({ base, content: next });
            }}
            sending={sending}
            sent={sent}
            error={error}
            priorOutreach={priorOutreach}
            onSend={() => send()}
            onSendAnyway={() => send(true)}
            onClose={() => {
              setPriorOutreach(null);
              setConfirming(null);
            }}
          />
        )}
        {confirming === "stop" && (
          <ConfirmDialog
            message={`Stop the outreach to ${lead.pocEmail}? No further emails will be sent.`}
            confirmLabel="Stop"
            onConfirm={stop}
            onCancel={() => setConfirming(null)}
          />
        )}
      </td>
    </tr>
  );
}

function LeadDetails({ lead, onClose }: { lead: OutreachLead; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows: [string, string][] = [
    ["Country", lead.country || "—"],
    ["City", lead.city || "—"],
    ["Grade", lead.grade || "—"],
    ["School", lead.school || "—"],
    ["Added to the LMS", formatDate(lead.addedAt)],
    ["Assigned to", lead.assignedTo],
    ["School counselor", lead.pocName || "—"],
    ["Their designation", lead.pocDesignation || "—"],
    ["Their email", lead.pocEmail || "—"],
    ["Outreach sent", formatDate(lead.sentAt)],
    ["Progress", progressNote(lead) ?? (lead.step ? `Email ${lead.step} of ${OUTREACH_EMAIL_COUNT}` : "—")],
    ...(lead.lastError ? ([["Last problem", lead.lastError]] as [string, string][]) : []),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${lead.studentName} details`}
        className="w-full max-w-md bg-white rounded-xl shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-semibold text-rise-black">{lead.studentName}</h2>
            <span
              className={`inline-block mt-1.5 px-2.5 py-0.5 text-xs font-medium rounded-md ${STATUS_STYLES[lead.status]}`}
            >
              {lead.status}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-rise-brown hover:text-rise-black text-lg leading-none"
          >
            ×
          </button>
        </div>
        <dl className="px-5 py-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-rise-brown">{label}</dt>
              <dd className="text-rise-black break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export default function SchoolOutreachClient({
  leads,
  countries,
  sendingEnabled,
}: {
  leads: OutreachLead[];
  countries: string[];
  sendingEnabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState<OutreachAssignee | "all">("all");
  const [country, setCountry] = useState("all");
  const [status, setStatus] = useState<OutreachStatus | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, PocDetails>>({});
  const [emailDrafts, setEmailDrafts] = useState<Record<string, EmailDraft>>({});
  const [page, setPage] = useState(1);
  const tableRef = useRef<HTMLDivElement>(null);

  // Any change to what is shown starts again from the first page.
  const resetting =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      setPage(1);
    };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter((l) => {
      if (assignee !== "all" && l.assignedTo !== assignee) return false;
      if (country !== "all" && l.country !== country) return false;
      if (status !== "all" && l.status !== status) return false;
      if (!q) return true;
      return [l.studentName, l.school, l.pocName, l.city].some((v) =>
        v.toLowerCase().includes(q)
      );
    });
  }, [leads, query, assignee, country, status]);

  // Clamped so a page emptied by a refresh shows the last page instead.
  const currentPage = Math.min(page, pageCount(filtered.length, PAGE_SIZE));
  const pageLeads = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  function goToPage(next: number) {
    setPage(next);
    // From the lower controls, bring the top of the new page into view.
    const top = tableRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) tableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const pagination = (
    <Pagination
      page={currentPage}
      pageSize={PAGE_SIZE}
      total={filtered.length}
      onPageChange={goToPage}
    />
  );

  // Looked up by ID so the details window shows refreshed data after a send.
  const selected = selectedId ? leads.find((l) => l.id === selectedId) ?? null : null;

  return (
    <div>
      <div className="relative mb-4">
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-rise-brown/60"
        >
          <circle cx="9" cy="9" r="6" />
          <path d="m13.5 13.5 4 4" strokeLinecap="round" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => resetting(setQuery)(e.target.value)}
          placeholder="Search by student, school, counselor, or city..."
          className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-gray-200 focus:border-rise-green focus:outline-none bg-white text-rise-black placeholder:text-rise-brown/50"
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <FilterPills
          label="Assigned To"
          options={OUTREACH_ASSIGNEES}
          value={assignee}
          onChange={resetting(setAssignee)}
        />
        <div className="flex items-center gap-2">
          <span className="text-sm text-rise-brown">Email Outreach Status:</span>
          <select
            value={status}
            onChange={(e) => resetting(setStatus)(e.target.value as OutreachStatus | "all")}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-rise-brown focus:outline-none focus:ring-2 focus:ring-rise-green/30"
          >
            <option value="all">All Statuses</option>
            {OUTREACH_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-rise-brown">Country:</span>
          <select
            value={country}
            onChange={(e) => resetting(setCountry)(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-rise-brown focus:outline-none focus:ring-2 focus:ring-rise-green/30"
          >
            <option value="all">All Countries</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      </div>

      {pagination}

      <div ref={tableRef} className="bg-white rounded-xl shadow-sm overflow-x-auto scroll-mt-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left">
              <th className={TH}>Student</th>
              <th className={`${TH} ${FIT}`}>Location</th>
              <th className={`${TH} ${FIT}`}>Grade</th>
              <th className={TH}>School</th>
              <th className={`${TH} ${FIT}`} title="The counselor at the student's school (POC)">
                School Counselor
              </th>
              <th className={`${TH} ${FIT}`}>Counselor Designation</th>
              <th className={`${TH} ${FIT}`}>Counselor Email</th>
              <th className={`${TH} ${FIT}`}>Assigned To</th>
              <th className={`${TH_WRAP} min-w-30`}>Email Outreach Status</th>
              <th className={`${TH} ${FIT}`} />
            </tr>
          </thead>
          <tbody>
            {pageLeads.map((lead) => (
              <LeadRow
                key={lead.id}
                lead={lead}
                poc={
                  drafts[lead.id] ?? {
                    pocName: lead.pocName,
                    pocDesignation: lead.pocDesignation,
                    pocEmail: lead.pocEmail,
                  }
                }
                onPocChange={(poc) => setDrafts((prev) => ({ ...prev, [lead.id]: poc }))}
                draft={emailDrafts[lead.id]}
                onDraftChange={(draft) => setEmailDrafts((prev) => ({ ...prev, [lead.id]: draft }))}
                sendingEnabled={sendingEnabled}
                onView={() => setSelectedId(lead.id)}
              />
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={10} className="px-5 py-10 text-center text-rise-brown">
                  {leads.length === 0
                    ? "No Direct students found."
                    : "No students match the current filters."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pagination}

      {selected && <LeadDetails lead={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
