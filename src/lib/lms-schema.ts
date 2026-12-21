/**
 * Every table and column name the portal reads out of the RISE LMS database.
 *
 * Querying Supabase directly couples this repo to the LMS schema, so all of
 * that coupling is collected here: a renamed column is a one-line fix in this
 * file, not a hunt through the data layer. A wrong name surfaces at runtime as
 * a PostgREST error (42P01 unknown table / 42703 unknown column) thrown by
 * selectRows, naming the table.
 *
 * Every name below was verified against the live schema with
 * `node scripts/inspect-lms-schema.mjs` — re-run it after any LMS migration.
 */

export const TABLES = {
  programs: "programs",
  profiles: "profiles",
  meetings: "meetings",
  mentorFeedback: "mentor_feedback",
  wcFeedback: "wc_feedback",
  // review_feedback (the PM's note to the counselor) is deliberately not read —
  // the progress modal excludes it by design, not just in the UI filter.
  finalEvaluation: "final_evaluations",
  mentorDetails: "mentor_details",
  mentorStatusHistory: "mentor_status_history",
  studentDetails: "student_details",
  parentDetails: "parent_details",
  papersSubmitted: "papers_submitted",
} as const;

/**
 * "Active mentor" is defined once, in the database: a mentor profile whose
 * mentor_details.is_active is true (a mentor with no mentor_details row counts
 * as active). The AI mentor mapping reads this view, so the Finder's Active tab
 * and the mapping cannot disagree.
 */
export const VIEWS = {
  activeMentors: "active_mentors",
} as const;

export const PROGRAMS = {
  id: "id", // text, not an integer
  studentId: "student_id", // uuid → profiles.id
  mentorId: "mentor_id", // uuid → profiles.id
  writingCoachId: "writing_coach_id", // uuid → profiles.id
  // The RISE counselor code, e.g. "PR12280" — the same value the portal holds
  // as Counselor ID in Airtable, and the safest link between the two systems.
  counselorId: "counselor_id",
  activeStudent: "active_student",
  parentId: "parent_id", // uuid → profiles.id (the parent's own profile)
  schoolName: "school_name",
  createdAt: "created_at", // set to the migration date for programs that predate the LMS
} as const;

/**
 * student_details, keyed by the student's profile. Only the columns the School
 * Counselor Outreach tab shows are listed: the table also holds parent name,
 * email and phone, which are deliberately not here. A few profiles have more
 * than one row, so read it with LIMIT 1 per profile.
 */
export const STUDENT_DETAILS = {
  profileId: "profile_id", // uuid → profiles.id
  countryOfResidence: "country_of_residence",
  currentGrade: "current_grade", // e.g. "Grade 11"
  schoolName: "school_name",
} as const;

/** parent_details: the only place the LMS keeps a city, on the parent's profile. */
export const PARENT_DETAILS = {
  profileId: "profile_id", // uuid → profiles.id (the parent)
  cityOfResidence: "city_of_residence",
} as const;

export const PROFILES = {
  id: "id", // uuid
  fullName: "full_name",
  email: "email",
  phone: "phone",
  role: "role", // enum; "mentor" for the roster
} as const;

/**
 * mentor_details, one row per mentor. Only the columns the Mentor Finder shows
 * are listed. The same table also holds bank account, SWIFT, IFSC, passport,
 * address and special-number columns: they are deliberately NOT here, so a
 * query can never select them by accident. Never `SELECT *` this table.
 */
export const MENTOR_DETAILS = {
  profileId: "profile_id", // uuid → profiles.id
  mentorId: "mentor_id", // text, e.g. "MENTOR0904"; unique
  rate: "rate", // numeric; the currency is a separate column
  currency: "currency", // Currency_ENUM: USD | INR | GBP
  university: "university",
  education: "education",
  researchInterest: "research_interest",
  linkedinUrl: "linkedin_url",
  interviewDate: "interview_date", // date
  notes: "notes",
  resumeUrl: "resume_url", // a Google Drive / Docs link
  resumeFilename: "resume_filename",
  isActive: "is_active", // boolean, default true
} as const;

/** One row per status change; rows are only ever inserted. */
export const MENTOR_STATUS_HISTORY = {
  profileId: "profile_id",
  isActive: "is_active", // the status it was changed TO
  changedBy: "changed_by",
  reason: "reason",
  changedAt: "changed_at",
} as const;

export const MEETINGS = {
  id: "id", // bigint
  programId: "program_id", // text → programs.id
  meetingType: "meeting_type", // meeting_type_enum
  meetingStatus: "meeting_status", // meeting_status_enum
  meetingNumber: "meeting_number",
  utcStart: "utc_start",
} as const;

/**
 * meeting_type_enum has four values, not the three the LMS integration notes
 * describe. M / WC / R are mentor, writing coach and review; L is undocumented
 * and is ignored rather than guessed at — unmapped types are dropped, so a new
 * enum value degrades to "not shown" instead of being mislabelled.
 */
export const MEETING_STATUS = {
  scheduled: "Scheduled",
  completed: "Completed",
  missed: "Missed",
  invalid: "Invalid",
} as const;

/** Columns common to the mentor and writing-coach feedback tables. */
export const FEEDBACK = {
  id: "id",
  meetingId: "meeting_id",
  attended: "attended",
  isOnTrack: "is_on_track", // nullable; null means unknown, not "off track"
  progressStage: "progress_stage",
  classNotes: "class_notes",
  keyTasks: "key_tasks",
  summary: "summary", // rendered as "Observations"
  createdAt: "created_at",
} as const;

/**
 * Staff-facing feedback columns, listed here so they are recognisable as
 * deliberate omissions. The progress modal is partner-facing, so these are
 * never selected:
 *
 *   handoff_note_for_wc, extra_support, flagged_status, steps_taken_offtrack,
 *   mentor_key_points, mentor_tasks, wc_key_points, wc_tasks
 */

export const FINAL_EVALUATION = {
  id: "id",
  // final_evaluations carries the program id directly, so it is reached without
  // going through the meeting that the evaluation replaces.
  programId: "program_id",
  meetingId: "meeting_id",
  attended: "attended",
  researchField: "research_field",
  projectTitle: "project_title",
  finalGrade: "final_grade",
  overallEvaluation: "overall_evaluation",
  performanceSummary: "performance_summary",
  metrics: "metrics", // jsonb: [{ n, label, rating, feedback }]
  recommendation: "recommendation",
  mentorComment: "mentor_comment",
  academicInstitution: "academic_institution",
  department: "department",
  submittedOn: "submitted_on",
} as const;

/**
 * papers_submitted, one row per program. Only the columns the Publications tab
 * shows are listed; the manuscript text, abstract and Drive ids stay out.
 */
export const PAPERS = {
  id: "id", // uuid
  fullName: "full_name",
  researchTopic: "research_topic",
  journal: "journal_for_publication",
  publicationUrl: "publication_url",
  status: "submission_status",
  country: "country",
  // The student's school counselor, as typed on the RISE submission form.
  // May hold the literal text "NA" and is empty on white-label rows.
  counselorName: "school_counselor_name",
  counselorEmail: "school_counselor_email",
  updatedAt: "updated_at",
} as const;
