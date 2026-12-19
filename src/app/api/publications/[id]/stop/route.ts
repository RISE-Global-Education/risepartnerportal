import { NextRequest, NextResponse } from "next/server";
import { stopOutreach } from "@/lib/publication-outreach";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stops the follow-up sequence for one paper. The middleware skips /api, so the
 * team and admin cookies are checked here, before any database call.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAdmin = req.cookies.get("ceo_auth")?.value === "1";
  const team = req.cookies.get("team_auth")?.value?.trim();
  if (!isAdmin && !team) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  const { id } = await params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "Invalid publication." }, { status: 400 });
  }

  try {
    const outreach = await stopOutreach(id, team || "Admin");
    if (!outreach) {
      return NextResponse.json({ error: "There is no active sequence to stop." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, outreach });
  } catch (err) {
    console.error("[publications] stop failed:", err);
    return NextResponse.json({ error: "Could not stop the sequence." }, { status: 500 });
  }
}
