import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConvexError } from "convex/values";
import { addDaysIso } from "../../convex/lib/domain";
import { todayIso } from "@/lib/dates";
import type { Id } from "../../convex/_generated/dataModel";

const requestMutation = vi.fn();
const push = vi.fn();
const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock("convex/react", () => ({ useMutation: () => requestMutation }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m), success: (m: string) => toastSuccess(m) } }));

import { RequestForm } from "@/components/loans/request-form";

const toolId = "tool123" as Id<"tools">;
const today = todayIso();

function setDates(start: string, end: string) {
  fireEvent.change(screen.getByLabelText("Start date"), { target: { value: start } });
  fireEvent.change(screen.getByLabelText("End date"), { target: { value: end } });
}

describe("RequestForm", () => {
  beforeEach(() => {
    requestMutation.mockReset();
    push.mockReset();
    toastError.mockReset();
  });

  it("blocks an end date before the start date", () => {
    render(<RequestForm toolId={toolId} bookedRanges={[]} />);
    setDates(addDaysIso(today, 5), addDaysIso(today, 2));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Request to borrow" })).toBeDisabled();
  });

  it("blocks dates overlapping an existing booking", () => {
    render(
      <RequestForm
        toolId={toolId}
        bookedRanges={[{ startDate: addDaysIso(today, 2), endDate: addDaysIso(today, 4) }]}
      />,
    );
    setDates(addDaysIso(today, 3), addDaysIso(today, 6));
    expect(screen.getByRole("alert")).toHaveTextContent("overlap");
    expect(screen.getByRole("button", { name: "Request to borrow" })).toBeDisabled();
  });

  it("submits valid dates and navigates to the new loan", async () => {
    requestMutation.mockResolvedValue("loan456");
    render(<RequestForm toolId={toolId} bookedRanges={[]} />);
    const start = addDaysIso(today, 10);
    const end = addDaysIso(today, 12);
    setDates(start, end);
    await userEvent.click(screen.getByRole("button", { name: "Request to borrow" }));
    expect(requestMutation).toHaveBeenCalledWith({ toolId, startDate: start, endDate: end });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard/loans/loan456"));
  });

  it("shows the server's safe error message and re-enables the form", async () => {
    requestMutation.mockRejectedValue(new ConvexError({ code: "CONFLICT", message: "Those dates are already booked." }));
    render(<RequestForm toolId={toolId} bookedRanges={[]} />);
    await userEvent.click(screen.getByRole("button", { name: "Request to borrow" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Those dates are already booked."));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Request to borrow" })).toBeEnabled();
  });
});
