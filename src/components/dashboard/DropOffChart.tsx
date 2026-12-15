import { BarRows, ChartCard, EmptyChart, SERIES_COLORS } from "./chart-style";

const STAGES: Record<string, { label: string; note: string; color: string }> = {
  Lead: {
    label: "Leads who never applied",
    note: "Counted once 30 days pass without an application",
    color: SERIES_COLORS.Lead,
  },
  Application: {
    label: "Applications dropped",
    note: "Follow-up status is Drop",
    color: SERIES_COLORS.Application,
  },
};

export default function DropOffChart({
  data,
}: {
  data: { stage: string; count: number }[];
}) {
  return (
    <ChartCard title="Drop-off" hint="People who came in during these dates and were lost">
      {data.length === 0 ? (
        <EmptyChart>No drop-offs for these dates. Leads only count as lost after 30 days.</EmptyChart>
      ) : (
        <BarRows
          rows={data.map((d) => ({
            label: STAGES[d.stage].label,
            value: d.count,
            valueText: d.count.toLocaleString("en-US"),
            note: STAGES[d.stage].note,
            color: STAGES[d.stage].color,
          }))}
        />
      )}
    </ChartCard>
  );
}
