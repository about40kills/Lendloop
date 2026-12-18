"use client";

import Link from "next/link";
import type { FunctionReturnType } from "convex/server";
import { ChevronRight, Hourglass } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { Card, CardContent } from "@/components/ui/card";
import { CategoryTile } from "@/components/tools/category-icon";
import { LoanStatusBadge } from "@/components/loans/loan-status-badge";
import { LoanActions } from "@/components/loans/loan-actions";
import { formatRange, formatTimestamp, todayIso } from "@/lib/dates";

export type LoanListItem = FunctionReturnType<typeof api.loans.myRequests>[number];

export function LoanList({ loans, role }: { loans: LoanListItem[]; role: "owner" | "borrower" }) {
  const today = todayIso();
  return (
    <ul className="space-y-3">
      {loans.map((loan) => {
        const overdue = loan.status === "approved" && loan.endDate < today;
        return (
          <li key={loan._id}>
            <Card>
              <CardContent className="flex flex-col gap-4 md:flex-row md:items-center">
                <CategoryTile category={loan.toolCategory} />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-semibold">{loan.toolName}</h2>
                    <LoanStatusBadge status={loan.status} overdue={overdue} />
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {role === "owner" ? `Requested by ${loan.counterpartFirstName}` : `Lent by ${loan.counterpartFirstName}`}
                    {" · "}
                    {formatRange(loan.startDate, loan.endDate)}
                  </p>
                  <p className="text-xs text-muted-foreground">Requested {formatTimestamp(loan.requestedAt)}</p>
                  {role === "owner" && loan.status === "approved" && loan.returnRequestedAt && (
                    <p className="inline-flex items-center gap-1.5 text-sm font-medium text-highlight-foreground">
                      <Hourglass aria-hidden="true" className="size-4" />
                      {loan.counterpartFirstName} says it&apos;s been handed back — please confirm.
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <LoanActions
                    loanId={loan._id}
                    status={loan.status}
                    role={role}
                    toolName={loan.toolName}
                    returnRequestedAt={loan.returnRequestedAt}
                  />
                  <Link
                    href={`/dashboard/loans/${loan._id}`}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-primary hover:bg-accent"
                  >
                    Details <ChevronRight aria-hidden="true" className="size-4" />
                  </Link>
                </div>
              </CardContent>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
