"use client";

import { useState } from "react";
import { rangeLabel } from "@/lib/date-range";
import DayCalendar from "./DayCalendar";

type Field = "from" | "to";

/** From and To, each opening a calendar to pick its date. `min` and `today` are the first and last days with data. */
export default function DateRangeForm({
  from,
  to,
  min,
  today,
  onApply,
}: {
  from: string;
  to: string;
  min: string;
  today: string;
  onApply: (from: string, to: string) => void;
}) {
  const [start, setStart] = useState(from);
  const [end, setEnd] = useState(to);
  const [open, setOpen] = useState<Field | null>(null);

  // Picking a first day later than the last one (or the reverse) moves the other along with it.
  function pick(field: Field, day: string) {
    if (field === "from") {
      setStart(day);
      if (day > end) setEnd(day);
      setOpen("to"); // on to the last day
    } else {
      setEnd(day);
      if (day < start) setStart(day);
      setOpen(null);
    }
  }

  const fields: { field: Field; label: string; value: string }[] = [
    { field: "from", label: "From", value: start },
    { field: "to", label: "To", value: end },
  ];

  return (
    <form
      role="dialog"
      aria-label="Pick dates"
      onSubmit={(e) => {
        e.preventDefault();
        onApply(start, end);
      }}
      className="space-y-3"
    >
      {fields.map(({ field, label, value }) => (
        <div key={field}>
          <span className="block text-sm font-medium text-rise-black" id={`date-${field}`}>{label}</span>
          <button
            type="button"
            aria-labelledby={`date-${field}`}
            aria-expanded={open === field}
            onClick={() => setOpen(open === field ? null : field)}
            className={`mt-1 w-full flex items-center justify-between rounded-lg border bg-white px-3 py-2 text-sm text-left text-rise-black hover:border-gray-400 ${
              open === field ? "border-rise-green ring-2 ring-rise-green/30" : "border-gray-300"
            }`}
          >
            {rangeLabel(value, value)}
            <svg className="w-4 h-4 text-rise-brown" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
              <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
              <path d="M3 8.5h14M7 2.5v4M13 2.5v4" strokeLinecap="round" />
            </svg>
          </button>
          {open === field && (
            <DayCalendar
              key={field}
              value={value}
              from={start}
              to={end}
              min={min}
              max={today}
              onPick={(day) => pick(field, day)}
            />
          )}
        </div>
      ))}
      <p className="text-sm text-rise-brown">Pick the same date twice to see a single day.</p>
      <button type="submit" className="w-full bg-rise-green text-white text-sm font-medium rounded-lg py-2 hover:bg-rise-green/90">
        Show these dates
      </button>
    </form>
  );
}
