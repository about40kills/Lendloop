/**
 * Shared domain constants and pure business rules for LendLoop.
 *
 * This module has no Convex runtime dependencies so it can be imported by
 * Convex functions, the Next.js frontend and unit tests alike.
 */

export const TOOL_CATEGORIES = [
  "Power Tools",
  "Garden",
  "Kitchen",
  "Camping",
  "Automotive",
  "Cleaning",
  "Other",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const TOOL_CONDITIONS = ["New", "Like New", "Good", "Fair", "Worn"] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const AVAILABILITY_STATUSES = ["available", "unavailable", "removed"] as const;
export type AvailabilityStatus = (typeof AVAILABILITY_STATUSES)[number];

export const LOAN_STATUSES = [
  "pending",
  "approved",
  "declined",
  "returned",
  "cancelled",
] as const;
export type LoanStatus = (typeof LOAN_STATUSES)[number];

export const ROLES = ["user", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const NOTIFICATION_EVENT_TYPES = [
  "borrow_request_created",
  "borrow_request_approved",
  "borrow_request_declined",
  "loan_returned",
  "overdue_reminder",
] as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPES)[number];

export const LIMITS = {
  toolNameMin: 2,
  toolNameMax: 80,
  descriptionMax: 1000,
  userNameMax: 120,
  /** Longest single loan a borrower can request, in days (inclusive). */
  maxLoanDays: 30,
  /** How far in the future a loan may start, in days. */
  maxDaysAhead: 180,
} as const;

/** Statuses that "hold" a tool for a date range. */
export const ACTIVE_LOAN_STATUSES: readonly LoanStatus[] = ["pending", "approved"];

// ---------------------------------------------------------------------------
// Loan state machine
// ---------------------------------------------------------------------------

export type LoanActor = "owner" | "borrower" | "system";

/**
 * Allowed transitions: from -> to -> which actors may perform it.
 * Return is confirmed by the OWNER (lender): a borrower may only flag that
 * they have handed the tool back, which does not change the status.
 */
const TRANSITIONS: Record<LoanStatus, Partial<Record<LoanStatus, LoanActor[]>>> = {
  pending: {
    approved: ["owner"],
    declined: ["owner", "system"],
    cancelled: ["borrower"],
  },
  approved: {
    returned: ["owner"],
  },
  declined: {},
  returned: {},
  cancelled: {},
};

export function canTransition(from: LoanStatus, to: LoanStatus, actor: LoanActor): boolean {
  return TRANSITIONS[from]?.[to]?.includes(actor) ?? false;
}

export function isTerminalStatus(status: LoanStatus): boolean {
  return Object.keys(TRANSITIONS[status]).length === 0;
}

// ---------------------------------------------------------------------------
// Dates. Loans use calendar dates (YYYY-MM-DD), interpreted in UTC.
// ---------------------------------------------------------------------------

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function toUtcDayNumber(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / DAY_MS);
}

export function todayIso(now: number = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function addDaysIso(isoDate: string, days: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Inclusive day count, e.g. 2026-01-01 → 2026-01-03 is 3 days. */
export function loanLengthDays(startDate: string, endDate: string): number {
  return toUtcDayNumber(endDate) - toUtcDayNumber(startDate) + 1;
}

/** Inclusive ranges overlap if each starts on or before the other ends. */
export function rangesOverlap(
  a: { startDate: string; endDate: string },
  b: { startDate: string; endDate: string },
): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

export type DateRangeError =
  | "invalid_start"
  | "invalid_end"
  | "end_before_start"
  | "start_in_past"
  | "too_long"
  | "too_far_ahead";

export function validateLoanDates(
  startDate: string,
  endDate: string,
  now: number = Date.now(),
): DateRangeError | null {
  if (!isValidIsoDate(startDate)) return "invalid_start";
  if (!isValidIsoDate(endDate)) return "invalid_end";
  // End must be on or after start (a same-day borrow is a 1-day loan).
  if (endDate < startDate) return "end_before_start";
  const today = todayIso(now);
  if (startDate < today) return "start_in_past";
  if (loanLengthDays(startDate, endDate) > LIMITS.maxLoanDays) return "too_long";
  if (toUtcDayNumber(startDate) - toUtcDayNumber(today) > LIMITS.maxDaysAhead) {
    return "too_far_ahead";
  }
  return null;
}

export const DATE_ERROR_MESSAGES: Record<DateRangeError, string> = {
  invalid_start: "Start date is not a valid date.",
  invalid_end: "End date is not a valid date.",
  end_before_start: "End date must be on or after the start date.",
  start_in_past: "Start date cannot be in the past.",
  too_long: `Loans can be at most ${LIMITS.maxLoanDays} days long.`,
  too_far_ahead: `Loans can start at most ${LIMITS.maxDaysAhead} days from today.`,
};

// ---------------------------------------------------------------------------
// Overdue reminder policy
// ---------------------------------------------------------------------------

/**
 * A loan is overdue once its endDate is strictly before today (UTC) and it is
 * still `approved` (i.e. the owner has not confirmed the return).
 */
export function daysOverdue(endDate: string, now: number = Date.now()): number {
  return toUtcDayNumber(todayIso(now)) - toUtcDayNumber(endDate);
}

/**
 * Reminder schedule (days overdue at which a new reminder period starts):
 * day 1, day 3, day 7, then every 7 days, capped at MAX_REMINDERS.
 * A borrower therefore receives at most one reminder per period.
 */
export const REMINDER_THRESHOLDS = [1, 3, 7, 14, 21, 28] as const;
export const MAX_REMINDERS = REMINDER_THRESHOLDS.length;

/** Returns the reminder period index (0-based) or null if no reminder is due. */
export function reminderPeriod(overdueDays: number): number | null {
  let period: number | null = null;
  REMINDER_THRESHOLDS.forEach((threshold, i) => {
    if (overdueDays >= threshold) period = i;
  });
  return period;
}

export function overdueReminderKey(loanId: string, period: number): string {
  return `overdue-reminder:${loanId}:${period}`;
}

export function notificationKey(eventType: NotificationEventType, loanId: string): string {
  return `notify:${eventType}:${loanId}`;
}
