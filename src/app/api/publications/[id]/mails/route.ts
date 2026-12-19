import { NextRequest, NextResponse } from "next/server";
import { hasPlaceholder } from "@/lib/publication-email-content";
import { getOutreachMails, saveFollowUpBodies } from "@/lib/publication-outreach";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 20_000;

function allowed(req: NextRequest): boolean {
  const isAdmin = req.cookies.get("ceo_auth")?.value === "1";
  const isTeam = !!req.cookies.get("team_auth")?.value;
  return isAdmin || isTeam;
}

/**
 * The saved text of a sequence's four mails (the popup shows them).
 * The middleware skips /api, so the cookies are checked here.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!allowed(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid publication." }, { status: 400 });
  try {
    const mails = await getOutreachMails(id);
    if (!mails) return NextResponse.json({ error: "No mails started for this paper." }, { status: 404 });
    return NextResponse.json({ mails });
  } catch (err) {
    console.error("[publications] reading mails failed:", err);
    return NextResponse.json({ error: "Could not load the mails." }, { status: 500 });
  }
}

/**
 * Saves edits to mails 2 to 4 of a running sequence. Mails already sent cannot change
 * (the database ignores them), and nothing is sent from here: the cron sends the saved
 * text when each mail is due.
 */
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!allowed(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Invalid publication." }, { status: 400 });

  let body: { followUps?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const given = (body.followUps && typeof body.followUps === "object" ? body.followUps : {}) as Record<string, unknown>;
  const bodies = {} as Record<"2" | "3" | "4", string>;
  for (const k of ["2", "3", "4"] as const) {
    const v = given[k];
    if (typeof v !== "string" || !v.trim()) {
      return NextResponse.json({ error: `Mail ${k} cannot be empty.` }, { status: 400 });
    }
    if (v.length > MAX_BODY) {
      return NextResponse.json({ error: `Mail ${k} is too long.` }, { status: 400 });
    }
    bodies[k] = v.trim();
  }
  // The cron sends this text as it is, so a real sequence must not hold a link placeholder.
  if (!process.env.PUBLICATION_EMAIL_TEST_TO?.trim() && Object.values(bodies).some(hasPlaceholder)) {
    return NextResponse.json(
      { error: "Replace the [bracketed link placeholders] before saving." },
      { status: 400 }
    );
  }

  try {
    const mails = await saveFollowUpBodies(id, bodies);
    if (!mails) {
      return NextResponse.json({ error: "This sequence is no longer running, so its mails cannot be changed." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, mails });
  } catch (err) {
    console.error("[publications] saving mails failed:", err);
    return NextResponse.json({ error: "Could not save the mails." }, { status: 500 });
  }
}
