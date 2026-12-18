import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { runPublicationFollowups } from "@/lib/publication-followups";
import { FollowupDelayError } from "@/lib/publication-sequence";

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Called once a day by the Supabase pg_cron job (see
// scripts/schedule-publication-followups.sql). Never open to the public: with
// no secret configured, every request is refused.
export async function POST(request: NextRequest) {
  const expected = process.env.CRON_WEBHOOK_SECRET;
  if (!expected || !secretMatches(request.headers.get("x-cron-secret"), expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json(await runPublicationFollowups());
  } catch (err) {
    if (err instanceof FollowupDelayError) {
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
    console.error("[Publications] Follow-up run failed:", err);
    return NextResponse.json({ error: "Follow-up run failed" }, { status: 500 });
  }
}
