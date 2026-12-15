"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { addMonths, monthGrid, monthLabel, monthStart } from "@/lib/calendar";
import { addDays } from "@/lib/date-range";

const WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
const RANGE_TINT = "rgba(28, 124, 84, 0.12)";

const fullDate = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC",
  });

function NavButton({ label, onClick, disabled, path }: { label: string; onClick: () => void; disabled: boolean; path: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="h-8 w-8 flex items-center justify-center rounded-lg text-rise-black hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"
    >
      <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  );
}

/**
 * One month, for picking one day. The days between `from` and `to` are tinted so
 * the pick is seen in context. Days before `min` or after `max` can't be picked.
 * Arrow keys move between days, Page Up and Page Down between months.
 */
export default function DayCalendar({
  value,
  from,
  to,
  min,
  max,
  onPick,
}: {
  value: string;
  from: string;
  to: string;
  min: string;
  max: string;
  onPick: (day: string) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(true); // the selected day takes focus as the calendar opens
  const [month, setMonth] = useState(monthStart(value));
  const [cursor, setCursor] = useState(value);

  const canGoBack = month > monthStart(min);
  const canGoForward = month < monthStart(max);

  function moveCursor(day: string) {
    const clamped = day < min ? min : day > max ? max : day;
    moveFocus.current = true;
    setCursor(clamped);
    setMonth(monthStart(clamped));
  }

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    root.current?.querySelector<HTMLElement>(`[data-day="${cursor}"]`)?.focus();
  });

  function onKeyDown(e: KeyboardEvent) {
    const moves: Record<string, string> = {
      ArrowLeft: addDays(cursor, -1),
      ArrowRight: addDays(cursor, 1),
      ArrowUp: addDays(cursor, -7),
      ArrowDown: addDays(cursor, 7),
      PageUp: addMonths(cursor, -1).slice(0, 8) + cursor.slice(8),
      PageDown: addMonths(cursor, 1).slice(0, 8) + cursor.slice(8),
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    moveCursor(moves[e.key]);
  }

  return (
    <div ref={root} onKeyDown={onKeyDown} className="mt-2 rounded-lg border border-gray-200 p-2" role="group" aria-label="Choose a date">
      <div className="flex items-center justify-between mb-1">
        <NavButton
          label="Earlier month"
          onClick={() => setMonth(addMonths(month, -1))}
          disabled={!canGoBack}
          path="M12 4l-6 6 6 6"
        />
        <span className="text-sm font-semibold text-rise-black" aria-live="polite">{monthLabel(month)}</span>
        <NavButton
          label="Later month"
          onClick={() => setMonth(addMonths(month, 1))}
          disabled={!canGoForward}
          path="M8 4l6 6-6 6"
        />
      </div>

      <div role="grid" aria-label={monthLabel(month)}>
        <div role="row" className="grid grid-cols-[repeat(7,2.25rem)]">
          {WEEKDAYS.map((d) => (
            <span key={d} role="columnheader" className="h-8 flex items-center justify-center text-xs font-medium text-rise-brown">
              {d}
            </span>
          ))}
        </div>
        {monthGrid(month).map((week) => (
          <div key={week[0]} role="row" className="grid grid-cols-[repeat(7,2.25rem)]">
            {week.map((day, column) => {
              if (monthStart(day) !== month) return <span key={day} role="gridcell" className="h-9" />;

              const disabled = day < min || day > max;
              const selected = day === value;
              const endpoint = day === from || day === to;
              const inside = day >= from && day <= to;
              const band =
                from === to || !inside
                  ? undefined
                  : day === from
                    ? `linear-gradient(to right, transparent 50%, ${RANGE_TINT} 50%)`
                    : day === to
                      ? `linear-gradient(to left, transparent 50%, ${RANGE_TINT} 50%)`
                      : RANGE_TINT;
              const edge = inside && !endpoint ? (column === 0 ? "rounded-l-full" : column === 6 ? "rounded-r-full" : "") : "";

              return (
                <span key={day} role="gridcell" className={`h-9 flex items-center justify-center ${edge}`} style={{ background: band }}>
                  <button
                    type="button"
                    data-day={day}
                    disabled={disabled}
                    tabIndex={day === cursor ? 0 : -1}
                    aria-label={fullDate(day)}
                    aria-pressed={selected}
                    onClick={() => onPick(day)}
                    className={`h-8 w-8 rounded-full text-sm tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-rise-green ${
                      selected
                        ? "bg-rise-green text-white font-semibold"
                        : endpoint
                          ? "bg-rise-green/25 text-rise-black font-semibold"
                          : disabled
                            ? "text-gray-300 cursor-not-allowed"
                            : "text-rise-black hover:bg-gray-100"
                    }`}
                  >
                    {Number(day.slice(8))}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
