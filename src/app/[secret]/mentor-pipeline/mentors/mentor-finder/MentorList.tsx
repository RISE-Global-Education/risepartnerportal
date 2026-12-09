import { cookies } from "next/headers";
import { getMentors } from "@/lib/mentors";
import { canChangeMentorStatus } from "@/lib/mentor-access";
import MentorFinderClient from "./MentorFinderClient";

/** One tab of the Mentor Finder: every mentor with the given status. */
export default async function MentorList({ tab }: { tab: "active" | "inactive" }) {
  const wantActive = tab === "active";
  const [all, cookieStore] = await Promise.all([getMentors(), cookies()]);
  const mentors = all.filter((m) => m.active === wantActive);

  return (
    <MentorFinderClient
      mentors={mentors}
      tab={tab}
      canChangeStatus={canChangeMentorStatus(cookieStore)}
    />
  );
}
