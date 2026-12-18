import { describe, expect, it } from "vitest";
import {
  FollowupDelayError,
  countOwnMessages,
  addDaysSkippingWeekend,
  isBusinessDay,
  classifyThread,
  extractAddress,
  nextSendAfter,
  parseFollowupDelays,
  skipsWeekends,
} from "./publication-sequence";

// 2027-01-04 is a Monday; 10:00 UTC is 15:30 IST, the same calendar day.
const mon = new Date("2027-01-04T10:00:00Z");

describe("addDaysSkippingWeekend", () => {
  it("adds three days on a weekday", () => {
    expect(addDaysSkippingWeekend(mon, 3).toISOString()).toBe("2027-01-07T10:00:00.000Z"); // Thursday
  });
  it("moves Thursday + 3 (a Sunday) to Monday", () => {
    const thu = new Date("2027-01-07T10:00:00Z");
    expect(addDaysSkippingWeekend(thu, 3).toISOString()).toBe("2027-01-11T10:00:00.000Z");
  });
  it("moves Wednesday + 3 (a Saturday) to Monday", () => {
    const wed = new Date("2027-01-06T10:00:00Z");
    expect(addDaysSkippingWeekend(wed, 3).toISOString()).toBe("2027-01-11T10:00:00.000Z");
  });
  it("keeps Friday + 3 on Monday", () => {
    const fri = new Date("2027-01-08T10:00:00Z");
    expect(addDaysSkippingWeekend(fri, 3).toISOString()).toBe("2027-01-11T10:00:00.000Z");
  });
  it("never lands on a weekend, for any start day", () => {
    for (let d = 0; d < 14; d++) {
      const start = new Date(mon.getTime() + d * 24 * 60 * 60 * 1000);
      expect(isBusinessDay(addDaysSkippingWeekend(start, 3))).toBe(true);
    }
  });
});

describe("parseFollowupDelays", () => {
  it("defaults to 3 days after every mail", () => {
    const d = parseFollowupDelays(undefined);
    expect(d).toEqual([{ amount: 3, unit: "d" }, { amount: 3, unit: "d" }, { amount: 3, unit: "d" }]);
    expect(parseFollowupDelays("   ")).toEqual(d);
  });
  it("reads a testing value in minutes and applies it to every mail", () => {
    expect(parseFollowupDelays("2m")).toEqual(Array(3).fill({ amount: 2, unit: "m" }));
    expect(parseFollowupDelays("2 min")).toEqual(Array(3).fill({ amount: 2, unit: "m" }));
    expect(parseFollowupDelays("1h")).toEqual(Array(3).fill({ amount: 1, unit: "h" }));
  });
  it("reads one value per follow-up", () => {
    expect(parseFollowupDelays("3d, 4d,5d").map((x) => x.amount)).toEqual([3, 4, 5]);
  });
  it("rejects anything else rather than guessing", () => {
    for (const bad of ["abc", "0m", "3", "3w", "-2m", "3d,4d", "2m,"]) {
      expect(() => parseFollowupDelays(bad)).toThrow(FollowupDelayError);
    }
  });
  it("skips weekends only for a schedule in days", () => {
    expect(skipsWeekends(parseFollowupDelays("3d"))).toBe(true);
    expect(skipsWeekends(parseFollowupDelays("2m"))).toBe(false);
  });
});

describe("nextSendAfter", () => {
  const days = parseFollowupDelays("3d");
  it("schedules mails 2, 3 and 4, then stops", () => {
    expect(nextSendAfter(1, mon, days)).not.toBeNull();
    expect(nextSendAfter(2, mon, days)).not.toBeNull();
    expect(nextSendAfter(3, mon, days)).not.toBeNull();
    expect(nextSendAfter(4, mon, days)).toBeNull();
  });
  it("adds exactly two minutes in test mode, on any day, even a Saturday", () => {
    const sat = new Date("2027-01-09T10:00:00Z");
    expect(nextSendAfter(1, sat, parseFollowupDelays("2m"))!.toISOString()).toBe("2027-01-09T10:02:00.000Z");
  });
  it("uses each follow-up's own wait", () => {
    const d = parseFollowupDelays("1h,2h,3h");
    expect(nextSendAfter(2, mon, d)!.getTime() - mon.getTime()).toBe(2 * 60 * 60 * 1000);
  });
  it("moves a day-based due date off the weekend, to the start of that Monday (IST)", () => {
    const thu = new Date("2027-01-07T10:00:00Z");
    // 00:00 IST on Monday 11 Jan is 18:30 UTC on Sunday 10 Jan.
    expect(nextSendAfter(1, thu, days)!.toISOString()).toBe("2027-01-10T18:30:00.000Z");
  });
  it("makes a day-based mail due at the start of its day, so the 9 AM cron sends it that day", () => {
    // Monday 14:00 IST + 3 days = Thursday; due from Thursday 00:00 IST, before the 9 AM run.
    const mon14 = new Date("2027-01-04T08:30:00Z");
    expect(nextSendAfter(1, mon14, days)!.toISOString()).toBe("2027-01-06T18:30:00.000Z");
  });
});

describe("classifyThread", () => {
  const me = "Muskaan <muskaan@riseresearch.com>";
  const sent = (from: string) => ({ from, labelIds: ["SENT"] });
  const got = (from: string) => ({ from, labelIds: ["INBOX"] });
  it("sees no reply when only the sender wrote", () => {
    expect(classifyThread([sent("muskaan@riseresearch.com")], me)).toBe("none");
  });
  it("sees a reply from the counselor", () => {
    expect(classifyThread([sent(me), got("Amna <amna@school.org>")], me)).toBe("replied");
  });
  it("sees a bounce", () => {
    expect(
      classifyThread([sent(me), got("Mail Delivery Subsystem <mailer-daemon@googlemail.com>")], me)
    ).toBe("bounced");
  });
  it("ignores case in the sender address", () => {
    expect(classifyThread([got("MUSKAAN@riseresearch.com")], me)).toBe("none");
  });
  it("does not count our own mail as a reply when the FROM setting differs from the real account", () => {
    expect(classifyThread([sent("actual.account@riseresearch.com")], me)).toBe("none");
  });
  it("still sees a reply when the FROM setting is wrong", () => {
    expect(
      classifyThread([sent("actual.account@riseresearch.com"), got("amna@school.org")], me)
    ).toBe("replied");
  });
});

describe("classifyThread: delivery delay and counting", () => {
  const me = "muskaan@riseresearch.com";
  const daemon = (subject: string) => ({
    from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject, labelIds: ["INBOX"],
  });
  it("ignores a delivery-delay notice: not a reply and not a bounce", () => {
    expect(classifyThread([daemon("Delivery Status Notification (Delay)")], me)).toBe("none");
  });
  it("still treats a failure notice as a bounce", () => {
    expect(classifyThread([daemon("Delivery Status Notification (Failure)")], me)).toBe("bounced");
  });
  it("counts only the mails this inbox sent", () => {
    expect(
      countOwnMessages([
        { from: me, labelIds: ["SENT"] },
        { from: "a@b.org", labelIds: ["INBOX"] },
        { from: me, labelIds: ["SENT"] },
      ])
    ).toBe(2);
  });
});

describe("extractAddress", () => {
  it("handles plain and named addresses", () => {
    expect(extractAddress("A B <X@y.org>")).toBe("x@y.org");
    expect(extractAddress("x@y.org")).toBe("x@y.org");
  });
});

describe("isBusinessDay", () => {
  it("is true Monday to Friday and false on the weekend", () => {
    expect(isBusinessDay(new Date("2027-01-04T10:00:00Z"))).toBe(true); // Monday
    expect(isBusinessDay(new Date("2027-01-08T10:00:00Z"))).toBe(true); // Friday
    expect(isBusinessDay(new Date("2027-01-09T10:00:00Z"))).toBe(false); // Saturday
    expect(isBusinessDay(new Date("2027-01-10T10:00:00Z"))).toBe(false); // Sunday
  });
  it("reads the day in IST, not UTC", () => {
    // Friday 20:00 UTC is already Saturday 01:30 in India.
    expect(isBusinessDay(new Date("2027-01-08T20:00:00Z"))).toBe(false);
    // Sunday 20:00 UTC is already Monday 01:30 in India.
    expect(isBusinessDay(new Date("2027-01-10T20:00:00Z"))).toBe(true);
  });
});
