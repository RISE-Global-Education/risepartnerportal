import { getMentors } from "@/lib/mentors";
import MentorFinderTabs from "./MentorFinderTabs";

export default async function MentorFinderLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ secret: string }>;
}) {
  const { secret } = await params;
  const mentors = await getMentors();
  const activeCount = mentors.filter((m) => m.active).length;

  return (
    <div>
      <MentorFinderTabs
        secret={secret}
        activeCount={activeCount}
        inactiveCount={mentors.length - activeCount}
      />
      <div className="mt-6">{children}</div>
    </div>
  );
}
