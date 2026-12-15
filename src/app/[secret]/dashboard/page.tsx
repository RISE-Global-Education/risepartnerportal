import { Suspense } from "react";
import { getDashboardAnalytics } from "@/lib/analytics";
import { istDay, rangeKeyFromParams, rangeLabel, resolveRange } from "@/lib/date-range";
import TimePeriodSelector from "@/components/dashboard/TimePeriodSelector";
import FunnelOverviewCards from "@/components/dashboard/FunnelOverviewCards";
import FlowCharts from "@/components/dashboard/FlowCharts";
import ConversionFunnel from "@/components/dashboard/ConversionFunnel";
import DropOffChart from "@/components/dashboard/DropOffChart";
import VelocityChart from "@/components/dashboard/VelocityChart";
import TopCounselorsChart from "@/components/dashboard/TopCounselorsChart";
import CounselorActivityChart from "@/components/dashboard/CounselorActivityChart";
import DiscoveryOverviewCards from "@/components/dashboard/DiscoveryOverviewCards";
import DiscoveryLeadsChart from "@/components/dashboard/DiscoveryLeadsChart";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string }>;
}) {
  const range = resolveRange(rangeKeyFromParams(await searchParams));
  const analytics = await getDashboardAnalytics(range.key);
  const previousLabel =
    range.prevStartMs !== null && range.startMs !== null
      ? rangeLabel(istDay(range.prevStartMs), istDay(range.startMs - 1))
      : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Time Period Selector */}
      <div className="sticky top-14 z-40 bg-rise-cream py-3 -mx-4 px-4 sm:-mx-6 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-bold text-rise-black font-heading">Analytics Dashboard</h1>
          <Suspense>
            <TimePeriodSelector rangeKey={range.key} from={range.from} to={range.to} today={resolveRange("all").to} min={analytics.leadsOverTime[0].date} />
          </Suspense>
        </div>
      </div>

      {/* Section 1: Pipeline Snapshot */}
      <section className="mt-6">
        <h2 className="text-lg font-bold text-rise-black mb-3">Pipeline snapshot</h2>
        <FunnelOverviewCards
          stageCounts={analytics.stageCounts}
          stageCountsPrevious={analytics.stageCountsPrevious}
          previousLabel={previousLabel}
        />
      </section>

      {/* Section 2: Flow Over Time */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-rise-black mb-3">Flow over time</h2>
        <FlowCharts data={analytics.leadsOverTime} from={range.from} to={range.to} />
      </section>

      {/* Section 3: Conversion & Drop-off */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-rise-black mb-3">Conversion and drop-off</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <ConversionFunnel data={analytics.conversionFunnel} />
          <DropOffChart data={analytics.dropOffs} />
        </div>
      </section>

      {/* Section 4: Velocity */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-rise-black mb-3">Speed through the pipeline</h2>
        <VelocityChart data={analytics.velocity} />
      </section>

      {/* Section 5: Discovery Call Analytics */}
      <section className="mt-8">
        <h2 className="text-lg font-bold text-rise-black mb-3">Discovery calls</h2>
        <DiscoveryOverviewCards summary={analytics.discoverySummary} />
        <div className="mt-4">
          <DiscoveryLeadsChart data={analytics.discoveryLeadsOverTime} granularity={analytics.granularity} />
        </div>
      </section>

      {/* Section 6: Counselor Insights */}
      <section className="mt-8 pb-8">
        <h2 className="text-lg font-bold text-rise-black mb-3">Counselors</h2>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <TopCounselorsChart data={analytics.topCounselors} />
          <CounselorActivityChart data={analytics.counselorActivity} />
        </div>
      </section>
    </div>
  );
}
