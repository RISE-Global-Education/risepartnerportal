import type { ReactNode } from "react";

/** One color per thing, the same everywhere on the dashboard. All are 3:1 or better on white. */
export const SERIES_COLORS = {
  Lead: "#d97706",
  Application: "#2563eb",
  Client: "#059669",
  Brochure: "#ec4899",
};

export const AXIS_TICK = { fontSize: 12, fill: "#6b5540" };
export const GRID_COLOR = "#eee9df";
export const AXIS_COLOR = "#d6cfc2";

export function ChartCard({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="bg-white rounded-xl p-5 shadow-sm border border-gray-100 min-w-0">
      <h3 className="text-base font-semibold text-rise-black">{title}</h3>
      {hint && <p className="text-sm text-rise-brown mt-0.5">{hint}</p>}
      <div className="mt-4">{children}</div>
    </div>
  );
}

export function EmptyChart({ children }: { children: ReactNode }) {
  return <p className="text-sm text-rise-brown py-10 text-center">{children}</p>;
}

/** Horizontal bars with the name and value written out, so nothing depends on reading an axis. */
export function BarRows({
  rows,
}: {
  rows: { label: string; value: number; valueText: string; note?: string; color: string }[];
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-5">
      {rows.map((row) => (
        <div key={row.label}>
          <div className="flex items-baseline justify-between gap-3 mb-1.5">
            <span className="text-sm font-medium text-rise-black">{row.label}</span>
            <span className="text-lg font-bold text-rise-black tabular-nums">{row.valueText}</span>
          </div>
          <div className="h-3 bg-gray-100 rounded">
            {row.value > 0 && (
              <div
                className="h-3 rounded"
                style={{ width: `${(row.value / max) * 100}%`, minWidth: 4, backgroundColor: row.color }}
              />
            )}
          </div>
          {row.note && <p className="text-sm text-rise-brown mt-1.5">{row.note}</p>}
        </div>
      ))}
    </div>
  );
}
