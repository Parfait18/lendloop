import { LIMITS } from "./constants";
import { fail } from "./errors";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
// Control characters except tab, line feed and carriage return (kept in multi-line text).
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
// Every line break or control character, including Unicode line/paragraph separators, for single-line fields
// (names end up in e-mail subjects and logs, where a line break could forge headers or log lines).
const SINGLE_LINE_BREAKERS = /[\u0000-\u001F\u007F\u0085\u2028\u2029]+/g;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Calendar date (YYYY-MM-DD) in UTC. Loans are day-based, so UTC keeps comparisons stable. */
export function todayUtc(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function cleanText(
  value: string,
  field: string,
  maxLength: number,
  options: { required?: boolean; multiline?: boolean } = {},
): string {
  const required = options.required ?? true;
  const cleaned = options.multiline
    ? value.replace(CONTROL_CHARS, "").trim()
    : value.replace(SINGLE_LINE_BREAKERS, " ").replace(/ {2,}/g, " ").trim();
  if (required && cleaned.length === 0) fail("INVALID_INPUT", `${field} is required.`);
  if (cleaned.length > maxLength) {
    fail("INVALID_INPUT", `${field} must be at most ${maxLength} characters.`);
  }
  return cleaned;
}

export function isValidDate(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function daysBetween(start: string, end: string): number {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MS);
}

export function validateLoanDates(startDate: string, endDate: string, today: string): void {
  if (!isValidDate(startDate) || !isValidDate(endDate)) {
    fail("INVALID_INPUT", "Dates must use the YYYY-MM-DD format.");
  }
  if (startDate < today) fail("INVALID_INPUT", "A loan cannot start in the past.");
  if (endDate < startDate) fail("INVALID_INPUT", "The end date must be on or after the start date.");
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    fail("INVALID_INPUT", `A loan can last at most ${LIMITS.maxLoanDays} days.`);
  }
  if (daysBetween(today, startDate) > LIMITS.maxDaysAhead) {
    fail("INVALID_INPUT", `Requests can start at most ${LIMITS.maxDaysAhead} days ahead.`);
  }
}

/** Inclusive date ranges (YYYY-MM-DD strings compare lexicographically). */
export function rangesOverlap(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? "";
}

/** Queries receive "today" from the client (Convex queries must not read the clock). */
export function requireDateArg(value: string): string {
  if (!isValidDate(value)) fail("INVALID_INPUT", "Invalid date.");
  return value;
}
