import { BarRows, ChartCard, EmptyChart, SERIES_COLORS } from "./chart-style";

const STAGES: Record<string, { label: string; color: string; of?: string }> = {
  Lead: { label: "Leads", color: SERIES_COLORS.Lead },
  Application: { label: "Applications", color: SERIES_COLORS.Application, of: "leads applied" },
  Client: { label: "Clients", color: SERIES_COLORS.Client, of: "applications became clients" },
};

export default function ConversionFunnel({
  data,
}: {
  data: { stage: string; count: number; rate: number }[];
}) {
  return (
    <ChartCard title="Conversion funnel" hint="People who came in during these dates, and how far they have got so far">
      {data.every((d) => d.count === 0) ? (
        <EmptyChart>Nobody came in during these dates</EmptyChart>
      ) : (
        <BarRows
          rows={data.map((d) => ({
            label: STAGES[d.stage].label,
            value: d.count,
            valueText: d.count.toLocaleString("en-US"),
            note: STAGES[d.stage].of && `${d.rate}% of ${STAGES[d.stage].of}`,
            color: STAGES[d.stage].color,
          }))}
        />
      )}
    </ChartCard>
  );
}
