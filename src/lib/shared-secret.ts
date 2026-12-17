import { timingSafeEqual } from "node:crypto";

/**
 * Compares a secret from a request header with the expected value in
 * constant time. False when either is missing, so an unset env var refuses
 * every request rather than accepting an empty header.
 */
export function secretMatches(provided: string | null, expected: string | undefined): boolean {
  if (!provided || !expected) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
