import { describe, expect, it } from "vitest";
import {
  addDaysIso,
  canTransition,
  daysOverdue,
  isTerminalStatus,
  isValidIsoDate,
  loanLengthDays,
  overdueReminderKey,
  rangesOverlap,
  reminderPeriod,
  validateLoanDates,
} from "../../convex/lib/domain";

const NOW = Date.parse("2026-06-15T10:00:00Z");

describe("isValidIsoDate", () => {
  it("accepts real calendar dates", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2028-02-29")).toBe(true);
  });
  it("rejects malformed or impossible dates", () => {
    for (const bad of ["2026-02-30", "2026-13-01", "26-01-01", "2026/01/01", "", "2026-1-1"]) {
      expect(isValidIsoDate(bad)).toBe(false);
    }
  });
});

describe("validateLoanDates", () => {
  it("accepts a valid future range", () => {
    expect(validateLoanDates("2026-06-16", "2026-06-18", NOW)).toBeNull();
  });
  it("accepts a same-day loan starting today", () => {
    expect(validateLoanDates("2026-06-15", "2026-06-15", NOW)).toBeNull();
  });
  it("rejects end before start", () => {
    expect(validateLoanDates("2026-06-18", "2026-06-16", NOW)).toBe("end_before_start");
  });
  it("rejects a start in the past", () => {
    expect(validateLoanDates("2026-06-14", "2026-06-16", NOW)).toBe("start_in_past");
  });
  it("rejects loans longer than 30 days", () => {
    expect(validateLoanDates("2026-06-16", "2026-07-16", NOW)).toBe("too_long");
    expect(validateLoanDates("2026-06-16", "2026-07-15", NOW)).toBeNull();
  });
  it("rejects starts too far ahead", () => {
    expect(validateLoanDates(addDaysIso("2026-06-15", 181), addDaysIso("2026-06-15", 182), NOW)).toBe(
      "too_far_ahead",
    );
  });
  it("rejects invalid date strings", () => {
    expect(validateLoanDates("nope", "2026-06-16", NOW)).toBe("invalid_start");
    expect(validateLoanDates("2026-06-16", "2026-06-31", NOW)).toBe("invalid_end");
  });
});

describe("rangesOverlap / loanLengthDays", () => {
  const a = { startDate: "2026-06-10", endDate: "2026-06-12" };
  it("detects overlap including shared boundary days", () => {
    expect(rangesOverlap(a, { startDate: "2026-06-12", endDate: "2026-06-14" })).toBe(true);
    expect(rangesOverlap(a, { startDate: "2026-06-01", endDate: "2026-06-30" })).toBe(true);
  });
  it("treats adjacent ranges as non-overlapping", () => {
    expect(rangesOverlap(a, { startDate: "2026-06-13", endDate: "2026-06-14" })).toBe(false);
    expect(rangesOverlap(a, { startDate: "2026-06-01", endDate: "2026-06-09" })).toBe(false);
  });
  it("counts days inclusively", () => {
    expect(loanLengthDays("2026-06-10", "2026-06-12")).toBe(3);
    expect(loanLengthDays("2026-06-10", "2026-06-10")).toBe(1);
  });
});

describe("loan state machine", () => {
  it("lets only the owner approve or decline a pending request", () => {
    expect(canTransition("pending", "approved", "owner")).toBe(true);
    expect(canTransition("pending", "approved", "borrower")).toBe(false);
    expect(canTransition("pending", "declined", "owner")).toBe(true);
    expect(canTransition("pending", "declined", "borrower")).toBe(false);
  });
  it("lets only the borrower cancel a pending request", () => {
    expect(canTransition("pending", "cancelled", "borrower")).toBe(true);
    expect(canTransition("pending", "cancelled", "owner")).toBe(false);
  });
  it("requires the owner to confirm a return", () => {
    expect(canTransition("approved", "returned", "owner")).toBe(true);
    expect(canTransition("approved", "returned", "borrower")).toBe(false);
  });
  it("forbids leaving terminal states and skipping states", () => {
    expect(canTransition("returned", "approved", "owner")).toBe(false);
    expect(canTransition("declined", "approved", "owner")).toBe(false);
    expect(canTransition("pending", "returned", "owner")).toBe(false);
    expect(canTransition("approved", "cancelled", "borrower")).toBe(false);
    expect(isTerminalStatus("returned")).toBe(true);
    expect(isTerminalStatus("pending")).toBe(false);
  });
});

describe("overdue reminder policy", () => {
  it("computes days overdue relative to today in UTC", () => {
    expect(daysOverdue("2026-06-14", NOW)).toBe(1);
    expect(daysOverdue("2026-06-15", NOW)).toBe(0);
    expect(daysOverdue("2026-06-20", NOW)).toBe(-5);
  });
  it("maps overdue days to reminder periods", () => {
    expect(reminderPeriod(0)).toBeNull();
    expect(reminderPeriod(1)).toBe(0);
    expect(reminderPeriod(2)).toBe(0);
    expect(reminderPeriod(3)).toBe(1);
    expect(reminderPeriod(6)).toBe(1);
    expect(reminderPeriod(7)).toBe(2);
    expect(reminderPeriod(100)).toBe(5);
  });
  it("builds stable idempotency keys", () => {
    expect(overdueReminderKey("abc123", 2)).toBe("overdue-reminder:abc123:2");
    expect(overdueReminderKey("abc123", 2)).toBe(overdueReminderKey("abc123", 2));
  });
});
