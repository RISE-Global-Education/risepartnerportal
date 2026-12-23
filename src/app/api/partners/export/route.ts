import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/admin-access";
import { getPartnerExportCsv } from "@/lib/partner-export-data";

// Reads whole Airtable tables, which can take over a minute.
export const maxDuration = 300;

// POST because a filtered export sends the partners on screen, which is too long
// a list for a URL. Without `counselorIds`, every partner is exported.
export async function POST(request: NextRequest) {
  // The middleware skips /api, and this file holds every partner's contacts.
  if (!isAdmin(request.cookies)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const ids: unknown = body?.counselorIds;
  if (
    !body ||
    (ids !== undefined && !(Array.isArray(ids) && ids.every((id) => typeof id === "string")))
  ) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  try {
    const csv = await getPartnerExportCsv(ids as string[] | undefined);
    return new NextResponse(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="counselors-export-all-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("[partners/export] failed:", err);
    return NextResponse.json({ error: "Export failed" }, { status: 500 });
  }
}
