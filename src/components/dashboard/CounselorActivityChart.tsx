"use client";

import { ChartCard } from "./chart-style";

function formatDate(dateStr: string): string {
  if (!dateStr) return "Never";
  return new Date(dateStr).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function daysSince(dateStr: string): number {
  if (!dateStr) return Infinity;
  return Math.round((Date.now() - new Date(dateStr).getTime()) / (1000 * 60 * 60 * 24));
}

export default function CounselorActivityChart({
  data,
}: {
  data: {
    name: string;
    lastReferralDate: string;
    totalStudents: number;
    isActive: boolean;
  }[];
}) {
  const active = data.filter((d) => d.isActive);
  const cold = data.filter((d) => !d.isActive);

  return (
    <ChartCard title="Counselor activity" hint="As of today, for all time. Not affected by the dates above.">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <p className="text-sm font-medium text-emerald-700 mb-2">
            Active ({active.length})
          </p>
          <div className="space-y-1.5 max-h-[28rem] overflow-y-auto">
            {active.length === 0 ? (
              <p className="text-sm text-rise-brown">No active counselors</p>
            ) : (
              active.map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-2 bg-emerald-50 rounded-lg px-3 py-2">
                  <div>
                    <span className="text-sm font-medium text-rise-black">{c.name}</span>
                    <span className="text-sm text-rise-brown ml-2">{c.totalStudents} {c.totalStudents === 1 ? "student" : "students"}</span>
                  </div>
                  <span className="text-sm text-emerald-700 whitespace-nowrap">{daysSince(c.lastReferralDate)}d ago</span>
                </div>
              ))
            )}
          </div>
        </div>
        <div>
          <p className="text-sm font-medium text-red-700 mb-2">
            Cold / 60+ days ({cold.length})
          </p>
          <div className="space-y-1.5 max-h-[28rem] overflow-y-auto">
            {cold.length === 0 ? (
              <p className="text-sm text-rise-brown">All counselors active</p>
            ) : (
              cold.map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-2 bg-red-50 rounded-lg px-3 py-2">
                  <div>
                    <span className="text-sm font-medium text-rise-black">{c.name}</span>
                    <span className="text-sm text-rise-brown ml-2">{c.totalStudents} {c.totalStudents === 1 ? "student" : "students"}</span>
                  </div>
                  <span className="text-sm text-red-700 whitespace-nowrap">{formatDate(c.lastReferralDate)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </ChartCard>
  );
}
