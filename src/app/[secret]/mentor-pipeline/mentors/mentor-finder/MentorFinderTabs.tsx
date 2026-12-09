"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function MentorFinderTabs({
  secret,
  activeCount,
  inactiveCount,
}: {
  secret: string;
  activeCount: number;
  inactiveCount: number;
}) {
  const pathname = usePathname();
  const base = `/${secret}/mentor-pipeline/mentors/mentor-finder`;

  const tabs = [
    { label: "Active Mentors", count: activeCount, href: `${base}/active` },
    { label: "Inactive Mentors", count: inactiveCount, href: `${base}/inactive` },
  ];

  return (
    <div className="flex gap-1 border-b border-gray-200">
      {tabs.map((tab) => {
        const active = pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              active
                ? "border-rise-green text-rise-green"
                : "border-transparent text-rise-brown hover:text-rise-black hover:border-gray-300"
            }`}
          >
            {tab.label}
            <span className="ml-1.5 text-xs font-normal opacity-70">({tab.count})</span>
          </Link>
        );
      })}
    </div>
  );
}
