"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CartesianGrid, LabelList, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { startNavigationProgress } from "@/components/NavigationProgress";
import {
  bucketFullLabel, bucketLabel, bucketOf, bucketsBetween, rangeLabel, type Granularity,
} from "@/lib/date-range";
import {
  clampView, dayCount, MIN_VIEW_DAYS, niceTicks, panView, viewGranularity, zoomView, type View,
} from "@/lib/chart-view";
import { AXIS_COLOR, AXIS_TICK, GRID_COLOR, SERIES_COLORS } from "./chart-style";

// Brochure downloads is also dashed, so it can be told apart without relying on color.
const MEASURES = [
  { key: "leads", title: "Leads", color: SERIES_COLORS.Lead, dash: undefined },
  { key: "applications", title: "Applications", color: SERIES_COLORS.Application, dash: undefined },
  { key: "brochureDownloads", title: "Brochure downloads", color: SERIES_COLORS.Brochure, dash: "6 4" },
  { key: "clients", title: "Clients", color: SERIES_COLORS.Client, dash: undefined },
] as const;

type Key = (typeof MEASURES)[number]["key"];
type FlowPoint = { date: string } & Record<Key, number>;

const PERIOD_WORD: Record<Granularity, string> = { day: "Day", week: "Week", month: "Month" };
const AXIS_WIDTH = 44;
const RIGHT_MARGIN = 16;
const LABEL_WIDTH = 72; // room for one date on the axis
const DRAG_THRESHOLD = 4; // pixels before a press counts as a drag
const SETTLE_MS = 500; // how long the chart rests before the page follows it

const viewKey = (view: View) => `${view.from}..${view.to}`;

/** Sums days into days, weeks or months. */
function aggregate(days: FlowPoint[], granularity: Granularity): Map<string, FlowPoint> {
  const rows = new Map<string, FlowPoint>();
  for (const d of days) {
    const date = bucketOf(d.date, granularity);
    const row = rows.get(date) ?? { date, leads: 0, applications: 0, brochureDownloads: 0, clients: 0 };
    for (const m of MEASURES) row[m.key] += d[m.key];
    rows.set(date, row);
  }
  return rows;
}

function ToolButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="h-9 min-w-9 px-2 flex items-center justify-center rounded-md text-sm font-medium text-rise-black hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent"
    >
      {children}
    </button>
  );
}

function Icon({ path }: { path: string }) {
  return (
    <svg className="w-5 h-5" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  );
}

/**
 * `data` is every day on record, whatever the page's dates are, so the chart can
 * scroll and zoom without waiting for the server. `from` and `to` are the page's
 * dates. Once the chart comes to rest, the page is moved to the dates it shows,
 * so the cards and the other sections always describe what is on screen.
 */
export default function FlowCharts({ data, from, to }: { data: FlowPoint[]; from: string | null; to: string }) {
  const router = useRouter();
  const pathname = usePathname();

  const bounds = useMemo<View>(() => ({ from: data[0].date, to: data[data.length - 1].date }), [data]);
  const pageView = clampView({ from: from ?? bounds.from, to }, bounds);
  const pageKey = viewKey(pageView);

  const [view, setView] = useState<View>(pageView);
  const [hidden, setHidden] = useState<Key[]>([]);
  const [width, setWidth] = useState(0);
  // While dragging: how far, in points, the chart sits from its nearest whole position.
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  // The page's dates changed. If this chart asked for them it is already there (or
  // has moved on since); otherwise they came from the date picker, so go to them.
  const [seenKey, setSeenKey] = useState(pageKey);
  const [requested, setRequested] = useState<string[]>([]);
  if (pageKey !== seenKey) {
    const ours = requested.includes(pageKey);
    setSeenKey(pageKey);
    if (!ours) setView(pageView);
    if (!ours || requested[requested.length - 1] === pageKey) setRequested([]);
  }

  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    []
  );

  function changeView(next: View) {
    if (viewKey(next) === viewKey(view)) return;
    setView(next);
    if (settleTimer.current) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      const key = viewKey(next);
      if (key === (requested[requested.length - 1] ?? pageKey)) return; // the page is there, or on its way
      setRequested((r) => [...r, key]);
      startNavigationProgress();
      const query = key === viewKey(bounds) ? "period=all" : `from=${next.from}&to=${next.to}`;
      router.replace(`${pathname}?${query}`, { scroll: false });
    }, SETTLE_MS);
  }

  const granularity = viewGranularity(view);
  const days = useMemo(() => data.filter((d) => d.date >= view.from && d.date <= view.to), [data, view]);
  const buckets = useMemo(() => bucketsBetween(bounds.from, bounds.to, granularity), [bounds, granularity]);
  const allRows = useMemo(() => aggregate(data, granularity), [data, granularity]);
  const shownRows = useMemo(() => aggregate(days, granularity), [days, granularity]);
  const rows = Array.from(shownRows.values());

  // Points are placed by their position in the full history, so the chart can sit
  // part way between two of them while it is being dragged. A couple either side
  // are drawn too, so the lines run off the edge instead of stopping short.
  const first = buckets.indexOf(bucketOf(view.from, granularity));
  const last = buckets.indexOf(bucketOf(view.to, granularity));
  const firstDrawn = Math.max(first - 2, 0);
  const points = buckets.slice(firstDrawn, last + 3).map((date, i) => ({
    ...(shownRows.get(date) ?? allRows.get(date)!),
    index: firstDrawn + i,
  }));
  const domain: [number, number] = [first + offset - 0.5, last + offset + 0.5];

  const visible = MEASURES.filter((m) => !hidden.includes(m.key));
  // The next point on each side counts too, so a line leaving the chart exits at the side, not the top.
  const inReach = points.filter((p) => p.index >= first - 1 && p.index <= last + 1);
  const yTicks = niceTicks(Math.max(...inReach.flatMap((p) => visible.map((m) => p[m.key])), 0));
  const plotWidth = Math.max(width - AXIS_WIDTH - RIGHT_MARGIN, 1);
  const pointWidth = plotWidth / (last - first + 1);
  const labelEvery = width > 0 ? Math.ceil(LABEL_WIDTH / pointWidth) : last - first + 1;
  const xTicks = points.map((p) => p.index).filter((i) => i % labelEvery === 0 && i >= domain[0] && i <= domain[1]);

  const atStart = view.from <= bounds.from;
  const atEnd = view.to >= bounds.to;
  const jump = Math.max(1, Math.round((last - first + 1) * 0.75));

  const canvas = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, number>());
  const gesture = useRef<{
    x: number;
    spread: number; // distance between two fingers, for a pinch
    view: View;
    granularity: Granularity;
    pointWidth: number;
    moved: boolean;
  } | null>(null);
  const wheel = useRef({ zoom: 0, scroll: 0 });

  /** Where a screen position falls across the plot, from 0 to 1. */
  function anchorAt(clientX: number) {
    const left = canvas.current?.getBoundingClientRect().left ?? 0;
    return Math.min(Math.max((clientX - left - AXIS_WIDTH) / plotWidth, 0), 1);
  }

  function beginGesture() {
    const xs = Array.from(pointers.current.values());
    gesture.current = xs.length
      ? {
          x: xs.reduce((a, b) => a + b, 0) / xs.length,
          spread: xs.length > 1 ? Math.max(Math.abs(xs[0] - xs[1]), 20) : 0,
          view,
          granularity,
          pointWidth,
          moved: gesture.current?.moved ?? false,
        }
      : null;
  }

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    pointers.current.set(e.pointerId, e.clientX);
    beginGesture();
  }

  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    // Released outside the chart before the drag began.
    if (e.pointerType === "mouse" && e.buttons === 0) return onPointerEnd(e);
    pointers.current.set(e.pointerId, e.clientX);
    const xs = Array.from(pointers.current.values());

    if (xs.length > 1) {
      const factor = g.spread / Math.max(Math.abs(xs[0] - xs[1]), 20);
      if (Math.abs(Math.log(factor)) > 0.08) changeView(zoomView(g.view, bounds, factor, anchorAt(g.x)));
      return;
    }

    const distance = e.clientX - g.x;
    if (!g.moved) {
      if (Math.abs(distance) < DRAG_THRESHOLD) return;
      g.moved = true;
      setDragging(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const steps = -distance / g.pointWidth;
    const result = panView(g.view, bounds, Math.round(steps), g.granularity);
    changeView(result.view);
    setOffset(result.moved === Math.round(steps) ? steps - result.moved : 0);
  }

  function onPointerEnd(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId);
    setOffset(0);
    beginGesture(); // a finger left over from a pinch carries on as a drag
    if (pointers.current.size === 0) setDragging(false);
  }

  function onDoubleClick(e: MouseEvent) {
    changeView(zoomView(view, bounds, 0.5, anchorAt(e.clientX)));
  }

  // React's own wheel handler can't stop the browser from zooming or going back a page.
  // A plain vertical wheel is left alone, so the page still scrolls over the chart.
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        wheel.current.zoom += Math.min(Math.max(e.deltaY * unit, -30), 30) * 0.01;
        if (Math.abs(wheel.current.zoom) < 0.15) return;
        const factor = Math.exp(wheel.current.zoom);
        wheel.current.zoom = 0;
        changeView(zoomView(view, bounds, factor, anchorAt(e.clientX)));
        return;
      }
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0;
      if (!sideways) return;
      e.preventDefault();
      wheel.current.scroll += (sideways * unit) / pointWidth;
      const steps = Math.trunc(wheel.current.scroll);
      if (!steps) return;
      wheel.current.scroll -= steps;
      changeView(panView(view, bounds, steps).view);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  function toggle(key: Key) {
    setHidden((h) => {
      if (h.includes(key)) return h.filter((k) => k !== key);
      return h.length === MEASURES.length - 1 ? h : [...h, key]; // always leave one line
    });
  }

  return (
    <div>
      <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-rise-black" aria-live="polite">{rangeLabel(view.from, view.to)}</h3>
            <p className="text-sm text-rise-brown">One point per {granularity}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-gray-200 p-0.5">
              <ToolButton label="Earlier" onClick={() => changeView(panView(view, bounds, -jump).view)} disabled={atStart}>
                <Icon path="M12 4l-6 6 6 6" />
              </ToolButton>
              <ToolButton label="Later" onClick={() => changeView(panView(view, bounds, jump).view)} disabled={atEnd}>
                <Icon path="M8 4l6 6-6 6" />
              </ToolButton>
              <ToolButton label="Go to today" onClick={() => changeView(panView(view, bounds, buckets.length).view)} disabled={atEnd}>
                Today
              </ToolButton>
            </div>
            <div className="flex items-center rounded-lg border border-gray-200 p-0.5">
              <ToolButton label="Zoom out" onClick={() => changeView(zoomView(view, bounds, 1.6))} disabled={atStart && atEnd}>
                <Icon path="M4 10h12" />
              </ToolButton>
              <ToolButton
                label="Zoom in"
                onClick={() => changeView(zoomView(view, bounds, 1 / 1.6))}
                disabled={dayCount(view.from, view.to) <= MIN_VIEW_DAYS}
              >
                <Icon path="M4 10h12M10 4v12" />
              </ToolButton>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 mt-4">
          {MEASURES.map((m) => {
            const on = !hidden.includes(m.key);
            return (
              <button
                key={m.key}
                type="button"
                aria-pressed={on}
                title={on ? `Hide ${m.title}` : `Show ${m.title}`}
                onClick={() => toggle(m.key)}
                className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors hover:bg-gray-50 ${
                  on ? "border-gray-300 text-rise-black" : "border-gray-200 text-rise-brown line-through"
                }`}
              >
                <svg className="w-5 h-1" viewBox="0 0 20 4" aria-hidden>
                  <line x1="0" y1="2" x2="20" y2="2" stroke={on ? m.color : "#d1d5db"} strokeWidth="3" strokeDasharray={m.dash} />
                </svg>
                {m.title}
                <span className="font-bold tabular-nums">
                  {days.reduce((sum, d) => sum + d[m.key], 0).toLocaleString("en-US")}
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-sm text-rise-brown mt-2">Click a name to hide its line. Hiding Leads shows the smaller lines at full height.</p>

        <div
          ref={canvas}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
          onDoubleClick={onDoubleClick}
          className={`h-96 mt-3 select-none touch-pan-y [&_.recharts-wrapper]:outline-none [&_.recharts-surface]:outline-none ${
            dragging ? "cursor-grabbing [&_*]:!cursor-grabbing" : "cursor-grab [&_*]:!cursor-grab"
          }`}
        >
          <ResponsiveContainer width="100%" height="100%" onResize={(w) => setWidth(w)}>
            <LineChart data={points} margin={{ left: 0, right: RIGHT_MARGIN, top: 22, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={GRID_COLOR} />
              <XAxis
                dataKey="index"
                type="number"
                domain={domain}
                allowDataOverflow
                ticks={xTicks}
                interval={0}
                tick={AXIS_TICK}
                tickFormatter={(i: number) => (buckets[i] ? bucketLabel(buckets[i], granularity) : "")}
                tickLine={false}
                axisLine={{ stroke: AXIS_COLOR }}
              />
              <YAxis
                domain={[0, yTicks[yTicks.length - 1]]}
                ticks={yTicks}
                allowDataOverflow
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={AXIS_WIDTH}
              />
              <Tooltip
                cursor={dragging ? false : { stroke: "#83684F", strokeDasharray: "3 3" }}
                isAnimationActive={false}
                content={({ active, payload, label }) => {
                  const bucket = buckets[Number(label)];
                  if (!active || dragging || !payload?.length || !bucket) return null;
                  return (
                    <div className="bg-white rounded-lg shadow-md border border-gray-200 px-3 py-2">
                      <p className="text-sm text-rise-brown mb-1">{bucketFullLabel(bucket, granularity)}</p>
                      {visible.map((m) => (
                        <p key={m.key} className="text-sm text-rise-brown flex items-center gap-2">
                          <span className="w-3 h-0.5" style={{ backgroundColor: m.color }} aria-hidden />
                          <span className="text-base font-bold text-rise-black tabular-nums">{payload[0].payload[m.key]}</span>
                          {m.title}
                        </p>
                      ))}
                    </div>
                  );
                }}
              />
              {visible.map((m) => (
                <Line
                  key={m.key}
                  // "monotone" smooths the line but never swings past a real value, so a
                  // curve can't dip below 0 or rise above the actual peak. The dots are the real points.
                  type="monotone"
                  dataKey={m.key}
                  name={m.title}
                  stroke={m.color}
                  strokeWidth={2.5}
                  strokeDasharray={m.dash}
                  dot={
                    rows.length <= 31
                      ? { r: 3.5, fill: m.color, stroke: "#fff", strokeWidth: 1.5, strokeDasharray: "0", clipDot: false }
                      : false
                  }
                  activeDot={dragging ? false : { r: 6, stroke: "#fff", strokeWidth: 2 }}
                  isAnimationActive={false}
                >
                  {visible.length === 1 && rows.length <= 12 && !dragging && (
                    <LabelList
                      // Nothing for the points drawn past either edge.
                      valueAccessor={(entry) => {
                        const p = entry.payload as FlowPoint & { index: number };
                        return p.index >= first && p.index <= last ? p[m.key] : "";
                      }}
                      position="top"
                      offset={9}
                      fontSize={13}
                      fontWeight={600}
                      fill="#1a1a1a"
                    />
                  )}
                </Line>
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>

        <p className="text-sm text-rise-brown mt-2">
          Drag the chart to scroll. To zoom, double-click, pinch, or hold Ctrl (⌘ on Mac) and scroll.
        </p>
      </div>

      <details className="mt-4 bg-white rounded-xl shadow-sm border border-gray-100">
        <summary className="px-5 py-3 text-sm font-medium text-rise-green cursor-pointer">View these numbers as a table</summary>
        <div className="max-h-96 overflow-auto px-5 pb-4">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white">
              <tr className="text-rise-brown border-b border-gray-200">
                <th scope="col" className="text-left font-medium py-2 pr-4">{PERIOD_WORD[granularity]}</th>
                {MEASURES.map((m) => (
                  <th scope="col" key={m.key} className="text-right font-medium py-2 pl-4">{m.title}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.date} className="border-b border-gray-100 text-rise-black">
                  <th scope="row" className="text-left font-normal py-2 pr-4 whitespace-nowrap">{bucketFullLabel(d.date, granularity)}</th>
                  {MEASURES.map((m) => (
                    <td key={m.key} className="text-right py-2 pl-4 tabular-nums">{d[m.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
