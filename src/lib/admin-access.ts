import type { CookieReader } from "./mentor-access";

/**
 * True for the admin (CEO) login: the `ceo_auth` cookie set by
 * api/auth/ceo-login. The middleware skips /api, so an admin-only route
 * handler must call this itself before doing anything.
 */
export function isAdmin(cookies: CookieReader): boolean {
  return cookies.get("ceo_auth")?.value === "1";
}
