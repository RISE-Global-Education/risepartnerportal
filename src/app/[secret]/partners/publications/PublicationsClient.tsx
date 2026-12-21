"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { buildEmail1, buildFollowUp, followUpSubject, hasPlaceholder } from "@/lib/publication-email-content";

interface Outreach {
  status: "Active" | "Replied" | "Bounced" | "Stopped" | "Completed";
  step: number;
  nextSendAt: string | null;
  stoppedReason: string | null;
  isTest: boolean;
}

interface Publication {
  id: string;
  studentName: string;
  topic: string | null;
  journal: string | null;
  url: string;
  status: string | null;
  country: string | null;
  sender: "Nicki" | "Muskaan";
  counselorName: string | null;
  counselorEmail: string | null;
  outreach: Outreach | null;
}

const PAGE_SIZES = [25, 50, 100];
const OUTREACH_FILTERS = ["Not started", "Active", "Replied", "Bounced", "Stopped", "Completed"] as const;

/** Due times can be minutes apart in a test, so they carry the time too. */
function shortDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata",
  });
}

/** One line for the list: where the sequence is. */
function outreachLabel(o: Outreach | null): string {
  if (!o) return "Not started";
  if (o.status === "Active") {
    return o.nextSendAt ? `Mail ${o.step} sent · mail ${o.step + 1} due ${shortDateTime(o.nextSendAt)}` : `Mail ${o.step} sent`;
  }
  return o.status;
}

/** Why Mail is unavailable for a paper, or undefined when it can be sent. */
function mailBlockedReason(p: Publication, testRecipient: string | null): string | undefined {
  if (testRecipient) return undefined; // test mode: everything goes to the test address
  if (!p.counselorEmail) return "No counselor email on file";
  if (p.status !== "Paper Published") return "Only papers marked Paper Published are mailed";
  return undefined;
}
const mailable = (p: Publication, testRecipient: string | null) => !mailBlockedReason(p, testRecipient);

const OUTREACH_COLOR: Record<string, string> = {
  "Not started": "text-rise-brown",
  Active: "text-rise-green",
  Replied: "text-blue-700",
  Bounced: "text-red-600",
  Stopped: "text-rise-brown",
  Completed: "text-rise-brown",
};
const SELECT =
  "px-3 py-2 rounded-lg border border-gray-200 text-sm bg-white focus:border-rise-green focus:outline-none";

function uniqueSorted(values: (string | null)[]): string[] {
  return [...new Set(values.filter((v): v is string => !!v))].sort((x, y) => x.localeCompare(y));
}

interface PickerOption {
  value: string;
  label: string;
}

/**
 * Filter dropdown. A native <select> is as wide as its longest option and cannot be
 * positioned, so long names ran off the page. This opens a panel with full labels that wrap:
 * under its own button, or with `wide` (the journal list) centered in the filter card.
 */
function FilterPicker({
  label,
  value,
  options,
  onChange,
  wide = false,
}: {
  label: string;
  value: string;
  options: PickerOption[];
  onChange: (v: string) => void;
  wide?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setIsOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  const pick = (v: string) => {
    onChange(v);
    setIsOpen(false);
  };
  const top = (wrapRef.current?.offsetTop ?? 0) + (wrapRef.current?.offsetHeight ?? 0) + 6;
  const itemClass = (active: boolean) =>
    `block w-full text-left px-3 py-2 text-sm hover:bg-gray-50 ${active ? "bg-gray-100 font-medium" : ""}`;
  const shown = options.find((o) => o.value === value)?.label ?? options[0]?.label ?? "";

  return (
    // Wide (journal) panels center in the filter card, so that wrapper must not be positioned;
    // the others are `relative` and open right under their own button.
    <div ref={wrapRef} className={`max-w-[220px] ${wide ? "" : "relative"}`}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((o) => !o)}
        className={`${SELECT} w-full flex items-center justify-between gap-2 text-left`}
      >
        <span className="truncate">{shown}</span>
        <span aria-hidden className="text-xs text-rise-brown">▾</span>
      </button>
      {isOpen && (
        <div
          style={wide ? { top } : undefined}
          className={`absolute z-30 max-h-72 overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg ${
            wide
              ? "left-1/2 -translate-x-1/2 w-[min(40rem,calc(100%-2rem))]"
              : "left-0 top-full mt-1.5 w-max min-w-full max-w-[22rem]"
          }`}
        >
          {options.map((o) => (
            <button key={o.value} type="button" onClick={() => pick(o.value)} className={itemClass(o.value === value)}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const asOptions = (all: string, values: string[]): PickerOption[] => [
  { value: "", label: all },
  ...values.map((v) => ({ value: v, label: v })),
];

/** Page numbers to show: first, last, and a window around the current page. */
function pageList(current: number, total: number): (number | "gap")[] {
  const pages = new Set([1, total, current - 1, current, current + 1]);
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((x, y) => x - y);
  const out: (number | "gap")[] = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push("gap");
    out.push(n);
  });
  return out;
}

export default function PublicationsClient({
  publications: initial,
  testRecipient,
}: {
  publications: Publication[];
  testRecipient: string | null;
}) {
  // Sending or stopping changes a row here at once; the server copy catches up on reload.
  const [overrides, setOverrides] = useState<Record<string, Outreach | null>>({});
  const publications = useMemo(
    () => initial.map((p) => (p.id in overrides ? { ...p, outreach: overrides[p.id] } : p)),
    [initial, overrides]
  );
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [journal, setJournal] = useState("");
  const [sender, setSender] = useState<"" | "Nicki" | "Muskaan">("");
  const [outreachFilter, setOutreachFilter] = useState("");
  const [counselor, setCounselor] = useState<"" | "with" | "without">("");
  const [sort, setSort] = useState<"recent" | "student">("recent");
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Publication | null>(null);

  // Follow-up mails go out in the background, so re-read the server every 10 seconds
  // (only while this tab is visible) and drop the local overrides once fresh data arrives.
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 10_000);
    return () => clearInterval(id);
  }, [router]);
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setOverrides({});
  }

  const statuses = useMemo(() => uniqueSorted(publications.map((p) => p.status)), [publications]);
  const journals = useMemo(() => uniqueSorted(publications.map((p) => p.journal)), [publications]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = publications.filter((p) => {
      if (status && p.status !== status) return false;
      if (journal && p.journal !== journal) return false;
      if (sender && p.sender !== sender) return false;
      if (outreachFilter && (p.outreach?.status ?? "Not started") !== outreachFilter) return false;
      if (counselor === "with" && !p.counselorEmail) return false;
      if (counselor === "without" && p.counselorEmail) return false;
      if (!q) return true;
      return [p.studentName, p.topic, p.journal, p.counselorName, p.counselorEmail]
        .filter(Boolean)
        .some((v) => v!.toLowerCase().includes(q));
    });
    // The server already sends the most recently updated first.
    return sort === "student"
      ? [...list].sort((x, y) => x.studentName.localeCompare(y.studentName))
      : list;
  }, [publications, search, status, journal, sender, outreachFilter, counselor, sort]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, totalPages);
  const start = (current - 1) * pageSize;
  const rows = filtered.slice(start, start + pageSize);

  const filtersOn = !!(search || status || journal || sender || outreachFilter || counselor);
  // Any filter change goes back to page 1 so the user is never left on an empty page.
  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(1);
  };
  const clearAll = () => {
    setSearch("");
    setStatus("");
    setJournal("");
    setSender("");
    setOutreachFilter("");
    setCounselor("");
    setPage(1);
  };

  return (
    <div>
      {testRecipient && (
        <div className="mb-4 px-4 py-3 rounded-lg bg-amber-50 border border-amber-200 text-sm text-amber-900">
          <strong>Test mode.</strong> Every mail from this tab goes to {testRecipient}, not to the real
          counselors, and only test sequences are followed up.
        </div>
      )}
      <div className="relative bg-white rounded-xl border border-gray-200 p-4 mb-4 space-y-3">
        <div className="flex flex-wrap gap-3">
          <input
            value={search}
            onChange={(e) => change(setSearch)(e.target.value)}
            placeholder="Search student, topic, journal or counselor"
            className="flex-1 min-w-[240px] px-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-rise-green focus:outline-none"
          />
          <FilterPicker label="Status" value={status} options={asOptions("All statuses", statuses)} onChange={change(setStatus)} />
          <FilterPicker label="Journal" value={journal} options={asOptions("All journals", journals)} onChange={change(setJournal)} wide />
          <FilterPicker
            label="Sender"
            value={sender}
            onChange={(v) => change(setSender)(v as "" | "Nicki" | "Muskaan")}
            options={[
              { value: "", label: "Any sender" },
              { value: "Nicki", label: "From Nicki (US / UK / Canada)" },
              { value: "Muskaan", label: "From Muskaan (other countries)" },
            ]}
          />
          <FilterPicker
            label="Outreach"
            value={outreachFilter}
            options={asOptions("Any outreach status", [...OUTREACH_FILTERS])}
            onChange={change(setOutreachFilter)}
          />
          <FilterPicker
            label="Counselor email"
            value={counselor}
            onChange={(v) => change(setCounselor)(v as "" | "with" | "without")}
            options={[
              { value: "", label: "Any counselor email" },
              { value: "with", label: "Has counselor email" },
              { value: "without", label: "No counselor email" },
            ]}
          />
          <FilterPicker
            label="Sort"
            value={sort}
            onChange={(v) => setSort(v as "recent" | "student")}
            options={[
              { value: "recent", label: "Recently updated" },
              { value: "student", label: "Student A–Z" },
            ]}
          />
        </div>
        <div className="flex items-center justify-between text-sm text-rise-brown">
          <span>
            {filtered.length === publications.length
              ? `${filtered.length} publications`
              : `${filtered.length} of ${publications.length} publications`}
          </span>
          {filtersOn && (
            <button onClick={clearAll} className="text-rise-green font-medium hover:underline">
              Clear filters
            </button>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left text-rise-brown">
            <tr>
              <th className="px-4 py-3 font-medium">Student</th>
              <th className="px-4 py-3 font-medium">Paper</th>
              <th className="px-4 py-3 font-medium">Counselor</th>
              <th className="px-4 py-3 font-medium">From</th>
              <th className="px-4 py-3 font-medium">Outreach</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3" />
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => (
              <tr key={p.id} className="border-t border-gray-100">
                <td className="px-4 py-3 font-medium text-rise-black">{p.studentName}</td>
                <td className="px-4 py-3 max-w-xs">
                  <div className="truncate">{p.topic ?? "—"}</div>
                  <div className="text-xs text-rise-brown truncate">{p.journal ?? ""}</div>
                </td>
                <td className="px-4 py-3">
                  {p.counselorEmail ? (
                    <>
                      <div>{p.counselorName ?? "—"}</div>
                      <div className="text-xs text-rise-brown">{p.counselorEmail}</div>
                    </>
                  ) : (
                    <span className="text-xs text-red-600">No counselor email</span>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div>{p.sender}</div>
                  <div className="text-xs text-rise-brown">{p.country ?? "No country"}</div>
                </td>
                <td className="px-4 py-3">
                  <span className={`text-xs font-medium ${OUTREACH_COLOR[p.outreach?.status ?? "Not started"]}`}>
                    {outreachLabel(p.outreach)}
                  </span>
                  {p.outreach?.isTest && <span className="ml-1 text-[10px] text-amber-700">(test)</span>}
                </td>
                <td className="px-4 py-3 text-rise-brown">{p.status ?? "—"}</td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => setOpen(p)}
                    disabled={!p.outreach && !mailable(p, testRecipient)}
                    title={p.outreach ? undefined : mailBlockedReason(p, testRecipient)}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-rise-green rounded-lg hover:bg-rise-green/90 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {p.outreach ? "Details" : "Mail"}
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-rise-brown">
                  No publications match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 mt-4 text-sm text-rise-brown">
          <div className="flex items-center gap-2">
            <span>
              Showing {start + 1}–{Math.min(start + pageSize, filtered.length)} of {filtered.length}
            </span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className={SELECT}
              aria-label="Rows per page"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>{n} per page</option>
              ))}
            </select>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setPage(current - 1)}
              disabled={current === 1}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40 hover:bg-gray-50"
            >
              Previous
            </button>
            {pageList(current, totalPages).map((n, i) =>
              n === "gap" ? (
                <span key={`gap-${i}`} className="px-1">…</span>
              ) : (
                <button
                  key={n}
                  onClick={() => setPage(n)}
                  aria-current={n === current ? "page" : undefined}
                  className={`min-w-[2rem] px-2 py-1.5 rounded-lg border ${
                    n === current
                      ? "bg-rise-green border-rise-green text-white"
                      : "border-gray-200 bg-white hover:bg-gray-50"
                  }`}
                >
                  {n}
                </button>
              )
            )}
            <button
              onClick={() => setPage(current + 1)}
              disabled={current === totalPages}
              className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40 hover:bg-gray-50"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {open && (
        <PublicationModal
          pub={publications.find((p) => p.id === open.id) ?? open}
          testRecipient={testRecipient}
          onChange={(o) => setOverrides((prev) => ({ ...prev, [open.id]: o }))}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}

type Drafts = Record<1 | 2 | 3 | 4, string>;
const MAIL_NUMBERS = [1, 2, 3, 4] as const;
const MAIL_NAMES: Record<number, string> = {
  1: "Mail 1 · introduction",
  2: "Mail 2 · first reminder",
  3: "Mail 3 · second reminder",
  4: "Mail 4 · last reminder",
};

function PublicationModal({
  pub,
  testRecipient,
  onChange,
  onClose,
}: {
  pub: Publication;
  testRecipient: string | null;
  onChange: (o: Outreach | null) => void;
  onClose: () => void;
}) {
  // All four mails are drafted from the paper, then the person can edit each freely.
  const standard = useMemo(() => {
    const input = {
      sender: pub.sender,
      studentName: pub.studentName,
      counselorName: pub.counselorName,
      paperUrl: pub.url,
      country: pub.country,
    };
    const first = buildEmail1(input);
    return {
      subject: first.subject,
      bodies: {
        1: first.body,
        2: buildFollowUp(2, input).body,
        3: buildFollowUp(3, input).body,
        4: buildFollowUp(4, input).body,
      } as Drafts,
    };
  }, [pub.sender, pub.studentName, pub.counselorName, pub.url, pub.country]);

  const [subject, setSubject] = useState(standard.subject);
  const [drafts, setDrafts] = useState<Drafts>(standard.bodies);
  // The saved copy of mails 2 to 4, to know whether anything changed since.
  const [saved, setSaved] = useState<Drafts>(standard.bodies);
  const [openMails, setOpenMails] = useState<number[]>([1]);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const outreach = pub.outreach;
  const busy = state === "sending";
  const hasOutreach = !!outreach;
  const [loadedStep, setLoadedStep] = useState<number | null>(null);

  // A running sequence: show the mails as saved in the database, not the standard wording.
  useEffect(() => {
    if (!hasOutreach) return;
    let cancelled = false;
    fetch(`/api/publications/${pub.id}/mails`)
      .then((r) => r.json().then((d) => ({ ok: r.ok, d })))
      .then(({ ok, d }) => {
        if (cancelled || !ok) return;
        const m = d.mails as { step: number; firstSubject: string; mailBodies: Record<string, string> };
        const next = { ...standard.bodies };
        for (const n of MAIL_NUMBERS) if (m.mailBodies[String(n)]) next[n] = m.mailBodies[String(n)];
        setSubject(m.firstSubject);
        setDrafts(next);
        setSaved(next);
        setLoadedStep(m.step);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [hasOutreach, pub.id, standard.bodies]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  const sentUpTo = outreach ? outreach.step : 0;
  // Mails 2 to 4 can be edited while the sequence runs and the mail has not gone out.
  const canEditLater = !outreach || outreach.status === "Active";
  const dirty = [2, 3, 4].some((n) => drafts[n as 2 | 3 | 4] !== saved[n as 2 | 3 | 4]);
  const allOpen = openMails.length === MAIL_NUMBERS.length;

  function toggle(n: number) {
    setOpenMails((cur) => (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n]));
  }

  function setDraft(n: 1 | 2 | 3 | 4, v: string) {
    setDrafts((d) => ({ ...d, [n]: v }));
  }

  async function send() {
    setState("sending");
    setError("");
    try {
      const res = await fetch(`/api/publications/${pub.id}/mail`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject,
          body: drafts[1],
          followUps: { "2": drafts[2], "3": drafts[3], "4": drafts[4] },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not send the mail.");
      if (data.outreach) {
        onChange(data.outreach as Outreach);
      } else {
        // The mail went but its sequence could not be started. Show the row as held, so
        // the Mail button is not offered again and a second mail 1 is not sent.
        onChange({
          status: "Stopped", step: 1, nextSendAt: null, isTest: !!data.test,
          stoppedReason: "Mail 1 was sent, but its follow-ups could not be started. Check Gmail before sending again.",
        });
      }
      setSaved(drafts);
      setNotice(data.warning || `Mail 1 sent to ${(data.to as string[]).join(", ")}. Mails 2 to 4 are saved and will go out on schedule.`);
      setState("sent");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }

  async function saveLater() {
    setState("sending");
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/publications/${pub.id}/mails`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ followUps: { "2": drafts[2], "3": drafts[3], "4": drafts[4] } }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not save the mails.");
      // What the server kept: a mail that went out meanwhile keeps its sent text.
      const m = data.mails as { mailBodies: Record<string, string> };
      const next = { ...drafts };
      for (const n of MAIL_NUMBERS) if (m.mailBodies[String(n)]) next[n] = m.mailBodies[String(n)];
      setDrafts(next);
      setSaved(next);
      setNotice("Saved. These mails will go out as written.");
    } catch (e) {
      setError((e as Error).message);
    }
    setState("idle");
  }

  async function stop() {
    setState("sending");
    setError("");
    try {
      const res = await fetch(`/api/publications/${pub.id}/stop`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Could not stop the sequence.");
      onChange(data.outreach as Outreach);
    } catch (e) {
      setError((e as Error).message);
    }
    setState("idle");
  }

  const loading = hasOutreach && loadedStep === null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={() => !busy && onClose()}
    >
      <div
        className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 border-b border-gray-100">
          <div className="min-w-0">
            <h2 className="font-bold text-rise-black">
              {outreach ? "Outreach" : "Mails"} · {pub.studentName}
            </h2>
            <p className="text-xs text-rise-brown mt-1">From: {pub.sender}</p>
            {testRecipient ? (
              <p className="text-xs text-amber-800">
                To: {testRecipient} — TEST MODE (not sent to {pub.counselorEmail ?? "the counselor"})
              </p>
            ) : (
              <p className="text-xs text-rise-brown">
                To: {pub.counselorName ?? ""} &lt;{pub.counselorEmail}&gt;
              </p>
            )}
            <a
              href={pub.url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-rise-green hover:underline break-all"
            >
              {pub.url}
            </a>
          </div>
          <button onClick={onClose} disabled={busy} aria-label="Close" className="text-rise-brown hover:text-rise-black text-xl leading-none">
            ×
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-3">
          {outreach && (
            <div className="text-sm space-y-1">
              <p>
                <span className={`font-medium ${OUTREACH_COLOR[outreach.status]}`}>{outreach.status}</span>
                {outreach.isTest && <span className="ml-2 text-xs text-amber-700">(test)</span>}
                <span className="ml-3 text-rise-brown">{outreachLabel(outreach)}</span>
              </p>
              {outreach.stoppedReason && <p className="text-rise-brown">{outreach.stoppedReason}</p>}
            </div>
          )}

          <div className="flex items-center justify-between">
            <p className="text-xs text-rise-brown">
              Format: [words](https://link) makes a hyperlink, **words** makes bold. Bare links also work.
            </p>
            <button
              type="button"
              onClick={() => setOpenMails(allOpen ? [] : [...MAIL_NUMBERS])}
              className="text-xs text-rise-green hover:underline shrink-0 ml-3"
            >
              {allOpen ? "Compact all" : "Expand all"}
            </button>
          </div>

          {loading ? (
            <p className="text-sm text-rise-brown">Loading the saved mails…</p>
          ) : (
            MAIL_NUMBERS.map((n) => {
              const isOpen = openMails.includes(n);
              const wasSent = n <= sentUpTo;
              // Mail 1 is editable until it is sent; the rest until their own mail goes out.
              const editable = n === 1 ? !outreach : !wasSent && canEditLater;
              const placeholder = !testRecipient && hasPlaceholder(drafts[n]);
              return (
                <div key={n} className="border border-gray-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => toggle(n)}
                    aria-expanded={isOpen}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
                  >
                    <span className="text-sm font-medium text-rise-black">
                      {wasSent ? "✓ " : ""}
                      {MAIL_NAMES[n]}
                      {wasSent && <span className="ml-2 text-xs font-normal text-rise-green">sent</span>}
                      {!wasSent && outreach && n === sentUpTo + 1 && outreach.nextSendAt && (
                        <span className="ml-2 text-xs font-normal text-rise-brown">
                          due {shortDateTime(outreach.nextSendAt)}
                        </span>
                      )}
                      {placeholder && <span className="ml-2 text-xs font-normal text-amber-700">link missing</span>}
                    </span>
                    <span className="text-rise-brown text-xs">{isOpen ? "▲" : "▼"}</span>
                  </button>
                  {isOpen && (
                    <div className="px-4 pb-4 space-y-2">
                      <label className="block text-xs font-medium text-rise-brown">Subject</label>
                      {n === 1 ? (
                        <input
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          disabled={!editable}
                          className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-rise-green focus:outline-none disabled:bg-gray-50"
                        />
                      ) : (
                        <p className="px-3 py-2 rounded-lg bg-gray-50 text-sm text-rise-brown">
                          {followUpSubject(subject)}{" "}
                          <span className="text-xs">(same thread as mail 1)</span>
                        </p>
                      )}
                      <label className="block text-xs font-medium text-rise-brown">
                        Message{editable ? " (editable)" : wasSent ? " (as sent)" : ""}
                      </label>
                      <textarea
                        value={drafts[n]}
                        onChange={(e) => setDraft(n, e.target.value)}
                        disabled={!editable}
                        rows={n === 1 ? 14 : 10}
                        className="w-full px-3 py-2 rounded-lg border border-gray-200 text-sm focus:border-rise-green focus:outline-none disabled:bg-gray-50"
                      />
                      {placeholder && (
                        <p className="text-xs text-amber-700">
                          A [bracketed link] is still here. Replace it with the real link before this mail can go out.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          <p className="text-xs text-rise-brown">
            Mails 2 to 4 go out by themselves in the same thread, exactly as written here, on the
            schedule set for this portal, and stop as soon as the counselor replies.
          </p>
        </div>

        <div className="flex items-center justify-end gap-3 p-4 border-t border-gray-100">
          <span className={`text-xs mr-auto ${error ? "text-red-600" : "text-rise-green"}`}>
            {error || notice}
          </span>
          <button onClick={onClose} disabled={busy} className="px-4 py-2 text-sm text-rise-brown hover:text-rise-black">
            {state === "sent" || outreach ? "Close" : "Cancel"}
          </button>
          {outreach?.status === "Active" && (
            <button
              onClick={stop}
              disabled={busy}
              className="px-4 py-2 text-sm font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-40"
            >
              Stop sequence
            </button>
          )}
          {outreach?.status === "Active" && (
            <button
              onClick={saveLater}
              disabled={busy || loading || !dirty || [2, 3, 4].some((n) => !drafts[n as 2 | 3 | 4].trim())}
              className="px-4 py-2 text-sm font-medium text-white bg-rise-green rounded-lg hover:bg-rise-green/90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? "Saving…" : "Save mails 2 to 4"}
            </button>
          )}
          {!outreach && state !== "sent" && (
            <button
              onClick={send}
              disabled={busy || !subject.trim() || MAIL_NUMBERS.some((n) => !drafts[n].trim())}
              className="px-4 py-2 text-sm font-medium text-white bg-rise-green rounded-lg hover:bg-rise-green/90 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? "Sending…" : "Send Mail"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
