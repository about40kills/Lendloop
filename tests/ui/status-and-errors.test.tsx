import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { LoanStatusBadge } from "@/components/loans/loan-status-badge";
import { errorMessage } from "@/lib/errors";

describe("LoanStatusBadge", () => {
  it.each([
    ["pending", "Pending"],
    ["approved", "Active loan"],
    ["declined", "Declined"],
    ["returned", "Returned"],
    ["cancelled", "Cancelled"],
  ] as const)("labels %s as %s", (status, label) => {
    render(<LoanStatusBadge status={status} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it("shows Overdue for an approved loan past its end date", () => {
    render(<LoanStatusBadge status="approved" overdue />);
    expect(screen.getByText("Overdue")).toBeInTheDocument();
  });

  it("ignores the overdue flag on finished loans", () => {
    render(<LoanStatusBadge status="returned" overdue />);
    expect(screen.getByText("Returned")).toBeInTheDocument();
  });
});

describe("errorMessage", () => {
  it("shows messages from our own ConvexError payloads", () => {
    expect(errorMessage(new ConvexError({ code: "FORBIDDEN", message: "Not yours." }))).toBe("Not yours.");
  });

  it("hides raw errors behind a generic message", () => {
    expect(errorMessage(new Error("Server Error: stack at /convex/loans.ts:42"))).toBe(
      "Something went wrong. Please try again.",
    );
    expect(errorMessage("boom", "Fallback")).toBe("Fallback");
  });
});
