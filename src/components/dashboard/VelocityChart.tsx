import { BarRows, ChartCard, SERIES_COLORS } from "./chart-style";

// Each leg takes the color of the stage it ends at.
const COLORS = [SERIES_COLORS.Application, SERIES_COLORS.Client];

export default function VelocityChart({
  data,
}: {
  data: { label: string; avgDays: number | null; count: number }[];
}) {
  return (
    <ChartCard title="Average time between stages" hint="For people who reached the later stage during these dates">
      <BarRows
        rows={data.map((d, i) => ({
          label: d.label,
          value: d.avgDays ?? 0,
          valueText: d.avgDays === null ? "No data" : `${d.avgDays} ${d.avgDays === 1 ? "day" : "days"}`,
          note: d.count > 0 ? `Based on ${d.count.toLocaleString("en-US")} ${d.count === 1 ? "person" : "people"}` : undefined,
          color: COLORS[i],
        }))}
      />
    </ChartCard>
  );
}
