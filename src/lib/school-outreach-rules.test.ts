import { describe, expect, it } from "vitest";
import {
  assignOutreachLead,
  buildWebhookPayload,
  cleanCountry,
  parsePocDetails,
  sendBlockReason,
  shortGrade,
  statusesThatMayMoveTo,
} from "./school-outreach-rules";

describe("assignOutreachLead", () => {
  it("assigns the US, UK and Canada to Nicki", () => {
    for (const c of ["United States", "USA", "United Kingdom", "UK", "England", "Canada"]) {
      expect(assignOutreachLead(c)).toBe("Nicki");
    }
  });

  it("ignores case and stray whitespace", () => {
    expect(assignOutreachLead("  canada\t")).toBe("Nicki");
    expect(assignOutreachLead("UNITED  STATES")).toBe("Nicki");
  });

  it("assigns every other country, and a missing one, to Muskaan", () => {
    for (const c of ["India", "Singapore", "United Arab Emirates", "Qatar\t", "", null, undefined]) {
      expect(assignOutreachLead(c)).toBe("Muskaan");
    }
  });
});

describe("cleanCountry", () => {
  it("trims tabs and collapses spaces", () => {
    expect(cleanCountry("South Korea\t")).toBe("South Korea");
    expect(cleanCountry(null)).toBe("");
  });
});

describe("statusesThatMayMoveTo", () => {
  it("lets status move forward or repeat, never backwards", () => {
    expect(statusesThatMayMoveTo("Pending")).toEqual(["Pending"]);
    expect(statusesThatMayMoveTo("In Progress")).toEqual(["Pending", "In Progress"]);
    expect(statusesThatMayMoveTo("Completed")).toEqual(["Pending", "In Progress", "Completed"]);
  });
});

describe("parsePocDetails", () => {
  it("trims the fields and lower-cases the email", () => {
    expect(
      parsePocDetails({ pocName: "  Olivia  Carter ", pocDesignation: "Counselor", pocEmail: " Olivia@School.EDU " })
    ).toEqual({
      ok: true,
      value: { pocName: "Olivia Carter", pocDesignation: "Counselor", pocEmail: "olivia@school.edu" },
    });
  });

  it("rejects missing, non-text, invalid or overlong fields", () => {
    expect(parsePocDetails({ pocName: "", pocDesignation: 5, pocEmail: "a@b.co" })).toEqual({
      ok: false,
      error: "Add the school counselor's name, designation first.",
    });
    expect(parsePocDetails({ pocName: "A", pocDesignation: "B", pocEmail: "a@b" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/not valid/),
    });
    expect(parsePocDetails({ pocName: "A".repeat(201), pocDesignation: "B", pocEmail: "a@b.co" })).toMatchObject({
      ok: false,
      error: expect.stringMatching(/too long/),
    });
  });
});

describe("sendBlockReason", () => {
  const ready = {
    pocName: "Olivia Carter",
    pocDesignation: "College Counselor",
    pocEmail: "olivia@school.edu",
    sent: false,
  };

  it("allows sending when all three fields are filled and it has not been sent", () => {
    expect(sendBlockReason(ready)).toBeNull();
  });

  it("names the missing fields", () => {
    expect(sendBlockReason({ ...ready, pocName: "", pocEmail: " " })).toBe(
      "Add the school counselor's name, email first."
    );
  });

  it("rejects an invalid email", () => {
    expect(sendBlockReason({ ...ready, pocEmail: "olivia@school" })).toMatch(/not valid/);
  });

  it("blocks a second send", () => {
    expect(sendBlockReason({ ...ready, sent: true })).toBe("Already sent.");
  });
});

describe("shortGrade", () => {
  it("shortens 'Grade N' to the number and keeps other values", () => {
    expect(shortGrade("Grade 11")).toBe("11");
    expect(shortGrade("Gap Year")).toBe("Gap Year");
    expect(shortGrade(null)).toBe("");
  });
});

describe("buildWebhookPayload", () => {
  it("produces exactly the fields Make expects", () => {
    const payload = buildWebhookPayload(
      {
        id: "P-1",
        studentName: "Test Student",
        school: "Test School",
        grade: "11",
        country: "India",
        city: "Mumbai",
        assignedTo: "Muskaan",
      },
      { pocName: "Rahul", pocDesignation: "Counselor", pocEmail: "rahul@school.edu" },
      "https://portal.example/api/school-outreach/status"
    );
    expect(Object.keys(payload).sort()).toEqual(
      [
        "assignee",
        "callbackUrl",
        "city",
        "country",
        "grade",
        "leadId",
        "pocDesignation",
        "pocEmail",
        "pocName",
        "school",
        "studentName",
      ].sort()
    );
    expect(payload).toMatchObject({ leadId: "P-1", assignee: "Muskaan", pocEmail: "rahul@school.edu" });
  });
});
