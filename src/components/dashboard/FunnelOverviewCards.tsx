import type { FunnelStage } from "@/lib/types";

const STAGE_CONFIG: Record<FunnelStage, { bg: string; text: string; label: string; hint: string }> = {
  Lead: { bg: "bg-amber-50", text: "text-amber-800", label: "Leads", hint: "Came in, not applied yet" },
  Application: { bg: "bg-blue-50", text: "text-blue-800", label: "Applications", hint: "Open applications last updated in these dates" },
  Client: { bg: "bg-emerald-50", text: "text-emerald-800", label: "Clients", hint: "Became clients in these dates" },
};

export default function FunnelOverviewCards({
  stageCounts,
  stageCountsPrevious,
  previousLabel,
}: {
  stageCounts: Record<FunnelStage, number>;
  stageCountsPrevious: Record<FunnelStage, number>;
  previousLabel: string | null;
}) {
  const stages: FunnelStage[] = ["Lead", "Application", "Client"];

  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
      {stages.map((stage) => {
        const config = STAGE_CONFIG[stage];
        const current = stageCounts[stage];
        const previous = stageCountsPrevious[stage];
        const change = previous > 0 ? Math.round(((current - previous) / previous) * 100) : current > 0 ? 100 : 0;

        return (
          <div key={stage} className={`${config.bg} rounded-xl p-4 sm:p-5`}>
            <p className={`text-base font-semibold ${config.text}`}>
              {config.label}
            </p>
            <p className={`text-3xl sm:text-4xl font-bold ${config.text} mt-1`}>
              {current.toLocaleString("en-US")}
            </p>
            <p className="text-sm text-rise-brown mt-1">{config.hint}</p>
            {previous > 0 && (
              <p className={`text-sm font-medium mt-2 ${change >= 0 ? "text-emerald-700" : "text-red-600"}`}>
                {change > 0 ? "▲ " : change < 0 ? "▼ " : ""}{Math.abs(change)}% vs {previous.toLocaleString("en-US")} ({previousLabel})
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
