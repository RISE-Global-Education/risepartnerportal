"use client";

import { Bar, BarChart, CartesianGrid, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { bucketFullLabel, bucketLabel, type Granularity } from "@/lib/date-range";
import { AXIS_COLOR, AXIS_TICK, GRID_COLOR } from "./chart-style";

// With this many bars or fewer, each one has its number written above it.
const MAX_LABELLED_BARS = 10;

/** One measure over time, as bars on its own scale. */
export default function TimeBarChart({
  data,
  dataKey,
  name,
  color,
  granularity,
}: {
  data: Record<string, string | number>[];
  dataKey: string;
  name: string;
  color: string;
  granularity: Granularity;
}) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 20, bottom: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke={GRID_COLOR} />
          <XAxis
            dataKey="date"
            tick={AXIS_TICK}
            tickFormatter={(v: string) => bucketLabel(v, granularity)}
            tickLine={false}
            axisLine={{ stroke: AXIS_COLOR }}
            minTickGap={12}
          />
          <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} allowDecimals={false} width={40} />
          <Tooltip
            cursor={{ fill: "rgba(131, 104, 79, 0.08)" }}
            content={({ active, payload, label }) =>
              active && payload?.length ? (
                <div className="bg-white rounded-lg shadow-md border border-gray-200 px-3 py-2">
                  <p className="text-sm text-rise-brown">{bucketFullLabel(String(label), granularity)}</p>
                  <p className="text-sm text-rise-brown">
                    <span className="text-base font-bold text-rise-black">{payload[0].value}</span> {name}
                  </p>
                </div>
              ) : null
            }
          />
          <Bar dataKey={dataKey} name={name} fill={color} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false}>
            {data.length <= MAX_LABELLED_BARS && (
              <LabelList dataKey={dataKey} position="top" fontSize={13} fontWeight={600} fill="#1a1a1a" />
            )}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
