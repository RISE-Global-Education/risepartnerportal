import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-access";
import { refreshSchoolOutreach, stopOutreach } from "@/lib/school-outreach";

const PROGRAM_ID = /^[\x21-\x7e]{1,100}$/;

/**
 * Stops a lead's running email sequence, e.g. when the counselor answered by
 * phone: no further email is sent. Admin only.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ programId: string }> }
) {
  if (!isAdmin(req.cookies)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { programId } = await params;
  if (!PROGRAM_ID.test(programId)) {
    return NextResponse.json({ error: "Invalid student." }, { status: 400 });
  }

  if (!(await stopOutreach(programId))) {
    return NextResponse.json({ error: "This outreach is not running." }, { status: 409 });
  }

  refreshSchoolOutreach();
  return NextResponse.json({ ok: true });
}
