"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { startNavigationProgress } from "@/components/NavigationProgress";
import { rangeLabel } from "@/lib/date-range";
import DateRangeForm from "./DateRangeForm";

const buttonClass = (active: boolean) =>
  `px-3 py-1.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
    active ? "bg-rise-green text-white" : "text-rise-brown hover:bg-gray-50"
  }`;

/** `rangeKey`, `from` and `to` are the range the page resolved; `today` is the India date. */
export default function TimePeriodSelector({
  rangeKey,
  from,
  to,
  today,
  min,
}: {
  rangeKey: string;
  from: string | null;
  to: string;
  today: string;
  min: string; // the first day there is data for
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const isAllTime = rangeKey === "all";

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function navigate(changes: Record<string, string>) {
    const params = new URLSearchParams(searchParams.toString());
    for (const name of ["period", "from", "to"]) params.delete(name);
    for (const [name, value] of Object.entries(changes)) params.set(name, value);
    setOpen(false);
    if (params.toString() === searchParams.toString()) return;
    startNavigationProgress();
    router.push(`${pathname}?${params.toString()}`, { scroll: false });
  }

  return (
    <div ref={wrapper} className="relative">
      <div className="flex flex-wrap items-center gap-1 bg-white rounded-lg p-1 shadow-sm border border-gray-200">
        <button type="button" aria-pressed={isAllTime} onClick={() => navigate({ period: "all" })} className={buttonClass(isAllTime)}>
          All time
        </button>
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => setOpen((o) => !o)}
          className={`${buttonClass(!isAllTime)} flex items-center gap-1.5`}
        >
          <svg className="w-4 h-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
            <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
            <path d="M3 8.5h14M7 2.5v4M13 2.5v4" strokeLinecap="round" />
          </svg>
          {from ? rangeLabel(from, to) : "Pick dates"}
        </button>
      </div>

      {open && (
        <div className="absolute left-0 sm:left-auto sm:right-0 top-full mt-2 w-80 bg-white rounded-xl shadow-lg border border-gray-200 p-4">
          <DateRangeForm from={from ?? min} to={to} min={min} today={today} onApply={(start, end) => navigate({ from: start, to: end })} />
        </div>
      )}
    </div>
  );
}
