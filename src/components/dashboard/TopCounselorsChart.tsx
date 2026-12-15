import { ChartCard, EmptyChart, SERIES_COLORS } from "./chart-style";

const STAGES = [
  { key: "Lead", label: "Leads", color: SERIES_COLORS.Lead },
  { key: "Application", label: "Applications", color: SERIES_COLORS.Application },
  { key: "Client", label: "Clients", color: SERIES_COLORS.Client },
] as const;

export default function TopCounselorsChart({
  data,
}: {
  data: {
    name: string;
    total: number;
    Lead: number;
    Application: number;
    Client: number;
  }[];
}) {
  const max = Math.max(...data.map((d) => d.total), 1);

  return (
    <ChartCard title="Top referring counselors" hint="Students referred during these dates, by current stage">
      {data.length === 0 ? (
        <EmptyChart>No referrals during these dates</EmptyChart>
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 mb-4">
            {STAGES.map((s) => (
              <li key={s.key} className="flex items-center gap-1.5 text-sm text-rise-brown">
                <span className="w-3 h-3 rounded-sm" style={{ backgroundColor: s.color }} aria-hidden />
                {s.label}
              </li>
            ))}
          </ul>
          <div className="space-y-3">
            {data.map((c, i) => {
              const parts = STAGES.filter((s) => c[s.key] > 0);
              return (
                <div key={`${c.name}-${i}`}>
                  <div className="flex items-baseline justify-between gap-3 mb-1">
                    <span className="text-sm font-medium text-rise-black truncate" title={c.name}>{c.name}</span>
                    <span className="text-sm text-rise-brown shrink-0">
                      {parts.map((s) => `${c[s.key]} ${(c[s.key] === 1 ? s.key : s.label).toLowerCase()}`).join(", ")}
                      <span className="text-base font-bold text-rise-black tabular-nums ml-3">{c.total}</span>
                    </span>
                  </div>
                  <div className="flex gap-0.5 h-3" style={{ width: `${(c.total / max) * 100}%` }} aria-hidden>
                    {parts.map((s) => (
                      <div
                        key={s.key}
                        className="h-3 last:rounded-r"
                        style={{ flexGrow: c[s.key], flexBasis: 0, minWidth: 3, backgroundColor: s.color }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </ChartCard>
  );
}
