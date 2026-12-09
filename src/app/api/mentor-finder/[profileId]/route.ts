import { NextRequest, NextResponse } from "next/server";
import { MENTOR_RATE_PATTERN, MENTOR_RATE_HINT } from "@/lib/rate-format";
import { canEditMentorRate, getStatusChanger } from "@/lib/mentor-access";
import {
  MENTOR_CURRENCIES,
  setMentorActive,
  updateMentorRate,
  type MentorCurrency,
} from "@/lib/mentors";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_REASON_LENGTH = 500;

/**
 * Updates one mentor, identified by profiles.id. The body is exactly one of:
 *   { active: boolean, reason?: string }   switch the mentor's status
 *   { rate: "125 USD" }                    edit the rate
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ profileId: string }> }
) {
  const { profileId } = await params;
  if (!UUID.test(profileId)) {
    return NextResponse.json({ error: "Invalid mentor." }, { status: 400 });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const wantsStatus = "active" in body;
  const wantsRate = "rate" in body;
  if (wantsStatus === wantsRate) {
    return NextResponse.json({ error: "Send either active or rate." }, { status: 400 });
  }

  try {
    if (wantsStatus) {
      // Authorization before any database call. Mentor Success only.
      const changedBy = getStatusChanger(req.cookies);
      if (!changedBy) {
        return NextResponse.json(
          { error: "Only Mentor Success can change a mentor's status." },
          { status: 403 }
        );
      }
      if (typeof body.active !== "boolean") {
        return NextResponse.json({ error: "active must be true or false." }, { status: 400 });
      }
      const rawReason = typeof body.reason === "string" ? body.reason.trim() : "";
      if (rawReason.length > MAX_REASON_LENGTH) {
        return NextResponse.json(
          { error: `Reason must be ${MAX_REASON_LENGTH} characters or fewer.` },
          { status: 400 }
        );
      }

      const result = await setMentorActive(profileId, body.active, changedBy, rawReason || null);
      if (result === "not_found") {
        return NextResponse.json({ error: "Mentor not found." }, { status: 404 });
      }
      return NextResponse.json({ ok: true, active: body.active, changed: result === "changed" });
    }

    if (!canEditMentorRate(req.cookies)) {
      return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    }
    const rate = body.rate;
    if (typeof rate !== "string" || !MENTOR_RATE_PATTERN.test(rate)) {
      return NextResponse.json({ error: MENTOR_RATE_HINT }, { status: 400 });
    }
    const [amountText, currency] = rate.split(" ");
    if (!(MENTOR_CURRENCIES as readonly string[]).includes(currency)) {
      return NextResponse.json(
        { error: `Currency must be one of ${MENTOR_CURRENCIES.join(", ")}.` },
        { status: 400 }
      );
    }

    const result = await updateMentorRate(profileId, Number(amountText), currency as MentorCurrency);
    if (result === "not_found") {
      return NextResponse.json(
        { error: "This mentor has no details record yet, so the rate can't be set here." },
        { status: 404 }
      );
    }
    return NextResponse.json({ ok: true, rate });
  } catch (err) {
    console.error("[mentor-finder] update failed:", err);
    return NextResponse.json({ error: "Failed to update the mentor." }, { status: 502 });
  }
}
