"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  addDaysIso,
  DATE_ERROR_MESSAGES,
  LIMITS,
  rangesOverlap,
  validateLoanDates,
} from "../../../convex/lib/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { todayIso } from "@/lib/dates";

type Range = { startDate: string; endDate: string };

/**
 * Borrow-request form. Validation here is for fast feedback only; the
 * backend re-validates everything (dates, ownership, overlap, availability).
 */
export function RequestForm({ toolId, bookedRanges }: { toolId: Id<"tools">; bookedRanges: Range[] }) {
  const router = useRouter();
  const request = useMutation(api.loans.request);
  const today = todayIso();
  const [startDate, setStartDate] = useState(addDaysIso(today, 1));
  const [endDate, setEndDate] = useState(addDaysIso(today, 3));
  const [submitting, setSubmitting] = useState(false);

  const dateError = validateLoanDates(startDate, endDate);
  const clash = !dateError && bookedRanges.some((r) => rangesOverlap(r, { startDate, endDate }));
  const error = dateError ? DATE_ERROR_MESSAGES[dateError] : clash ? "Those dates overlap an existing booking." : null;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (error) return;
    setSubmitting(true);
    try {
      const loanId = await request({ toolId, startDate, endDate });
      toast.success("Request sent! The owner has been notified.");
      router.push(`/dashboard/loans/${loanId}`);
    } catch (e) {
      toast.error(errorMessage(e));
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="startDate">Start date</Label>
          <Input
            id="startDate"
            type="date"
            required
            min={today}
            max={addDaysIso(today, LIMITS.maxDaysAhead)}
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            aria-invalid={!!error}
            aria-describedby="date-help"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="endDate">End date</Label>
          <Input
            id="endDate"
            type="date"
            required
            min={startDate || today}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            aria-invalid={!!error}
            aria-describedby="date-help"
          />
        </div>
      </div>
      <p id="date-help" className={error ? "text-sm text-destructive" : "text-sm text-muted-foreground"} role={error ? "alert" : undefined}>
        {error ?? `Dates are inclusive. Loans can last up to ${LIMITS.maxLoanDays} days.`}
      </p>
      <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={!!error || submitting}>
        {submitting ? "Sending request…" : "Request to borrow"}
      </Button>
    </form>
  );
}
