/**
 * Who may change what on the Mentor Finder.
 *
 * The middleware skips /api, so a route handler is the only gate its endpoint
 * has: every mentor write must call one of these before touching the database.
 *
 * - Switching a mentor active or inactive: Mentor Success only. The admin
 *   (CEO) login can view the Finder but not change status.
 * - Editing a rate: Mentor Success or the admin login, as the Finder's rate
 *   edit has always been open to both.
 *
 * Both read the same cookies the login routes set (see api/auth/team-login):
 * `team_auth` (the person's name), `team_employee_types` and `ceo_auth`.
 */

/** Satisfied by both `NextRequest.cookies` and the `cookies()` store. */
export interface CookieReader {
  get(name: string): { value: string } | undefined;
}

function isMentorSuccess(cookies: CookieReader): boolean {
  return (cookies.get("team_employee_types")?.value ?? "")
    .split(",")
    .map((t) => t.trim())
    .includes("Mentor Success");
}

/**
 * The signed-in Mentor Success member's name, or null if the caller may not
 * change a mentor's status. The name is what the history log records.
 */
export function getStatusChanger(cookies: CookieReader): string | null {
  const name = cookies.get("team_auth")?.value?.trim();
  if (!name || !isMentorSuccess(cookies)) return null;
  return name;
}

export function canChangeMentorStatus(cookies: CookieReader): boolean {
  return getStatusChanger(cookies) !== null;
}

export function canEditMentorRate(cookies: CookieReader): boolean {
  if (cookies.get("ceo_auth")?.value === "1") return true;
  return canChangeMentorStatus(cookies);
}
