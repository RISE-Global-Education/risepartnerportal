"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export default function PartnersSubTabNav({
  secret,
  isAdmin,
}: {
  secret: string;
  isAdmin: boolean;
}) {
  const pathname = usePathname();
  const base = `/${secret}/partners`;

  const tabs = [
    { label: "Search", href: `${base}/search` },
    { label: "Calls", href: `${base}/calls` },
    { label: "Unsubscribe List", href: `${base}/unsubscribed` },
    { label: "Publications", href: `${base}/publications` },
    // Admin (CEO) only; the page itself 404s for the team login too.
    ...(isAdmin ? [{ label: "School Counselor Outreach", href: `${base}/school-outreach` }] : []),
  ];

  return (
    <div className="flex gap-1 mt-3 border-b border-gray-200">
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
          </Link>
        );
      })}
    </div>
  );
}
