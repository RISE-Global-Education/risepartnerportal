import { beforeEach, describe, expect, it, vi } from "vitest";

// The follow-up runner is tested with Gmail and the database replaced, so what it
// decides (who gets a mail, and when nothing is sent) is checked without any real send.
const sendEmail = vi.fn();
const getThreadMessages = vi.fn();
vi.mock("./gmail", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  getThreadMessages: (...a: unknown[]) => getThreadMessages(...a),
  publicationGmailConfig: () => ({
    clientId: "c", clientSecret: "s", refreshToken: "r", from: "Muskaan <muskaan@riseresearch.com>",
  }),
}));

const claimDue = vi.fn();
const endOutreach = vi.fn();
const hasRepliedElsewhere = vi.fn();
const hasBounced = vi.fn();
const isStillActive = vi.fn();
const isUnsubscribed = vi.fn();
const recordSent = vi.fn();
const releaseClaim = vi.fn();
vi.mock("./publication-outreach", () => ({
  claimDue: (...a: unknown[]) => claimDue(...a),
  endOutreach: (...a: unknown[]) => endOutreach(...a),
  hasRepliedElsewhere: (...a: unknown[]) => hasRepliedElsewhere(...a),
  hasBounced: (...a: unknown[]) => hasBounced(...a),
  isStillActive: (...a: unknown[]) => isStillActive(...a),
  isUnsubscribed: (...a: unknown[]) => isUnsubscribed(...a),
  recordSent: (...a: unknown[]) => recordSent(...a),
  releaseClaim: (...a: unknown[]) => releaseClaim(...a),
}));

import { runPublicationFollowups } from "./publication-followups";

const MONDAY = new Date("2027-01-04T05:00:00Z"); // 10:30 IST
const SATURDAY = new Date("2027-01-09T05:00:00Z");

function row(over: Record<string, unknown> = {}) {
  return {
    id: "row1", paperId: "paper1", sender: "Muskaan", toEmail: "counselor@school.org",
    counselorName: "Amna Khan", studentName: "Ashwin Rao", paperUrl: "https://journal.org/p",
    firstSubject: "Your student Ashwin Rao just published a research paper",
    threadId: "thread1", firstMessageId: "<m1@x>", step: 1, isTest: false, mailBodies: {}, ...over,
  };
}
const ours = { from: "Muskaan <muskaan@riseresearch.com>", labelIds: ["SENT"] };
const theirs = { from: "Amna <amna@school.org>", labelIds: ["INBOX"] };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.PUBLICATION_EMAILS_ENABLED = "true";
  delete process.env.PUBLICATION_EMAIL_TEST_TO;
  delete process.env.PUBLICATION_FOLLOWUP_DELAY;
  claimDue.mockResolvedValue([row()]);
  getThreadMessages.mockResolvedValue([ours]);
  isUnsubscribed.mockResolvedValue(false);
  hasRepliedElsewhere.mockResolvedValue(false);
  hasBounced.mockResolvedValue(false);
  isStillActive.mockResolvedValue(true);
  recordSent.mockResolvedValue(true);
  releaseClaim.mockResolvedValue(undefined);
  endOutreach.mockResolvedValue(undefined);
  sendEmail.mockResolvedValue({ id: "g1", threadId: "thread1", messageId: "<m2@x>" });
});

describe("runPublicationFollowups", () => {
  it("sends the follow-up only to the stored address, in the same thread", async () => {
    const r = await runPublicationFollowups(MONDAY);
    expect(r.sent).toBe(1);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("counselor@school.org");
    expect(mail.threadId).toBe("thread1");
    expect(mail.inReplyTo).toBe("<m1@x>");
    expect(mail.html).toContain("<p ");
    expect(mail.subject).toBe("Re: Your student Ashwin Rao just published a research paper");
    expect(recordSent).toHaveBeenCalledWith("row1", 2, "<m2@x>", expect.any(Date));
  });

  it("does nothing when switched off", async () => {
    process.env.PUBLICATION_EMAILS_ENABLED = "false";
    const r = await runPublicationFollowups(MONDAY);
    expect(r.enabled).toBe(false);
    expect(claimDue).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("runs on a Saturday when the delay is in minutes (a test schedule)", async () => {
    process.env.PUBLICATION_FOLLOWUP_DELAY = "2m";
    const r = await runPublicationFollowups(SATURDAY);
    expect(r.weekend).toBe(false);
    expect(r.sent).toBe(1);
    const due = recordSent.mock.calls[0][3] as Date;
    expect(due.getTime() - SATURDAY.getTime()).toBe(2 * 60 * 1000);
  });

  it("sends nothing at all when the delay setting is invalid", async () => {
    process.env.PUBLICATION_FOLLOWUP_DELAY = "soon";
    await expect(runPublicationFollowups(MONDAY)).rejects.toThrow(/PUBLICATION_FOLLOWUP_DELAY/);
    expect(claimDue).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does nothing on a Saturday", async () => {
    const r = await runPublicationFollowups(SATURDAY);
    expect(r.weekend).toBe(true);
    expect(claimDue).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("never touches a real sequence while test mode is on", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(getThreadMessages).not.toHaveBeenCalled();
    expect(releaseClaim).toHaveBeenCalledWith("row1");
    expect(r.skipped).toBe(1);
  });

  it("sends a test sequence to its stored test address with [TEST] in the subject", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    claimDue.mockResolvedValue([row({ isTest: true, toEmail: "rahul1@riseresearch.com" })]);
    await runPublicationFollowups(MONDAY);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.to).toBe("rahul1@riseresearch.com");
    // "Re: [TEST] X", matching the "[TEST] X" that mail 1 went out with, so Gmail keeps the thread.
    expect(mail.subject).toBe("Re: [TEST] Your student Ashwin Rao just published a research paper");
  });

  it("sends nothing when the thread cannot be read (e.g. no read scope)", async () => {
    getThreadMessages.mockRejectedValue(new Error("insufficient scope"));
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(releaseClaim).toHaveBeenCalledWith("row1");
    expect(r.failed).toBe(1);
  });

  it("stops the sequence and sends nothing after a reply", async () => {
    getThreadMessages.mockResolvedValue([ours, theirs]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Replied", "Counselor replied");
    expect(r.replied).toBe(1);
  });

  it("does not count its own mail as a reply when the FROM setting differs from the account", async () => {
    getThreadMessages.mockResolvedValue([{ from: "other.account@riseresearch.com", labelIds: ["SENT"] }]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.replied).toBe(0);
    expect(r.sent).toBe(1);
  });

  it("stops on a bounce", async () => {
    getThreadMessages.mockResolvedValue([ours, { from: "mailer-daemon@googlemail.com", labelIds: ["INBOX"] }]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Bounced", "Email bounced");
    expect(r.bounced).toBe(1);
  });

  it("stops, without mailing, a counselor on the Unsubscribe list", async () => {
    isUnsubscribed.mockResolvedValue(true);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(getThreadMessages).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Stopped", "Unsubscribed");
    expect(r.stopped).toBe(1);
  });

  it("stops a sequence whose counselor replied on another paper", async () => {
    hasRepliedElsewhere.mockResolvedValue(true);
    await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Replied", "Counselor replied on another paper");
  });

  it("sends one mail per counselor per run, holding the other paper for the next run", async () => {
    claimDue.mockResolvedValue([row(), row({ id: "row2", paperId: "paper2", toEmail: "Counselor@School.org" })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(releaseClaim).toHaveBeenCalledWith("row2");
    expect(r.sent).toBe(1);
    expect(r.skipped).toBe(1);
  });

  it("sends mail 3 with the brochure link for the student's country, when none was saved", async () => {
    claimDue.mockResolvedValue([row({ step: 2 })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.sent).toBe(1);
    expect(sendEmail.mock.calls[0][0].body).toContain("https://tinyurl.com/riseresearchprogram");
  });

  it("holds mail 3 while a saved mail still has a link placeholder", async () => {
    claimDue.mockResolvedValue([row({ step: 2, mailBodies: { "3": "see [brochure link]" } })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(releaseClaim).toHaveBeenCalledWith("row1");
    expect(r.skipped).toBe(1);
  });

  it("sends the mail as the team edited and saved it, not the standard wording", async () => {
    claimDue.mockResolvedValue([row({ step: 2, mailBodies: { "3": "Our own **third** mail, see [here](https://x.org/b)" } })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.sent).toBe(1);
    const mail = sendEmail.mock.calls[0][0];
    expect(mail.body).toBe("Our own third mail, see here (https://x.org/b)");
    expect(mail.html).toContain("<strong>third</strong>");
    expect(mail.body).not.toContain("buried");
  });

  it("holds a saved mail that still has a link placeholder", async () => {
    claimDue.mockResolvedValue([row({ step: 2, mailBodies: { "3": "see [brochure link]" } })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(r.skipped).toBe(1);
  });

  it("lets a test mail go out with a placeholder link (it only goes to the test address)", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    claimDue.mockResolvedValue([row({ step: 2, isTest: true, toEmail: "rahul1@riseresearch.com", mailBodies: { "3": "see [brochure link]" } })]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.sent).toBe(1);
    expect(sendEmail.mock.calls[0][0].body).toContain("[brochure link]");
  });

  it("does not send when the sequence was stopped after it was claimed", async () => {
    isStillActive.mockResolvedValue(false);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(r.skipped).toBe(1);
  });

  it("stops a sequence whose mail went out but could not be recorded, so it is never sent again", async () => {
    recordSent.mockRejectedValue(new Error("db down"));
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(releaseClaim).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Stopped", expect.stringMatching(/Mail 2 was sent but could not be recorded/));
    expect(r.failed).toBe(1);
  });

  it("sends nothing when the thread already holds more of our mails than recorded (a lost record)", async () => {
    // Recorded step is 1, but the thread has two of our mails: mail 2 already went out.
    getThreadMessages.mockResolvedValue([ours, { from: "muskaan@riseresearch.com", labelIds: ["SENT"] }]);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Stopped", expect.stringMatching(/already holds more mails/));
    expect(r.stopped).toBe(1);
  });

  it("does not treat a delivery-delay notice as a bounce", async () => {
    getThreadMessages.mockResolvedValue([
      ours,
      { from: "Mail Delivery Subsystem <mailer-daemon@googlemail.com>", subject: "Delivery Status Notification (Delay)", labelIds: ["INBOX"] },
    ]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.bounced).toBe(0);
    expect(r.sent).toBe(1);
  });

  it("stops a counselor whose address bounced on another paper", async () => {
    hasBounced.mockResolvedValue(true);
    const r = await runPublicationFollowups(MONDAY);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(endOutreach).toHaveBeenCalledWith("row1", "Bounced", "This address bounced on another paper");
    expect(r.bounced).toBe(1);
  });

  it("lets test sequences, which all share one test address, each send in the same run", async () => {
    process.env.PUBLICATION_EMAIL_TEST_TO = "rahul1@riseresearch.com";
    hasRepliedElsewhere.mockResolvedValue(true); // must be ignored for test rows
    claimDue.mockResolvedValue([
      row({ isTest: true, toEmail: "rahul1@riseresearch.com" }),
      row({ id: "row2", paperId: "paper2", isTest: true, toEmail: "rahul1@riseresearch.com" }),
    ]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.sent).toBe(2);
    expect(hasRepliedElsewhere).not.toHaveBeenCalled();
  });

  it("keeps going after one sequence fails", async () => {
    claimDue.mockResolvedValue([row(), row({ id: "row2", paperId: "paper2", toEmail: "b@other.org" })]);
    getThreadMessages.mockRejectedValueOnce(new Error("boom")).mockResolvedValue([ours]);
    const r = await runPublicationFollowups(MONDAY);
    expect(r.failed).toBe(1);
    expect(r.sent).toBe(1);
    expect(sendEmail.mock.calls[0][0].to).toBe("b@other.org");
  });
});
