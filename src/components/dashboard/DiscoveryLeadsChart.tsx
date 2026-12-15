"use client";

import type { Granularity } from "@/lib/date-range";
import { ChartCard, SERIES_COLORS } from "./chart-style";
import TimeBarChart from "./TimeBarChart";

export default function DiscoveryLeadsChart({
  data,
  granularity,
}: {
  data: { date: string; count: number }[];
  granularity: Granularity;
}) {
  return (
    <ChartCard title={`Discovery leads created per ${granularity}`}>
      <TimeBarChart data={data} dataKey="count" name="leads" color={SERIES_COLORS.Lead} granularity={granularity} />
    </ChartCard>
  );
}
