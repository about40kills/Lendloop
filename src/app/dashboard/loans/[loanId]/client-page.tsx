"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { ArrowLeft } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryTile } from "@/components/tools/category-icon";
import { TrustedBadge } from "@/components/tools/trusted-badge";
import { LoanStatusBadge } from "@/components/loans/loan-status-badge";
import { LoanActions } from "@/components/loans/loan-actions";
import { ActivityFeed } from "@/components/loans/activity-feed";
import { formatRange, formatTimestamp, todayIso } from "@/lib/dates";

export default function LoanDetailPage() {
  const { loanId } = useParams<{ loanId: string }>();
  const loan = useQuery(api.loans.get, { loanId: loanId as Id<"loans"> });

  if (loan === undefined) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const overdue = loan.status === "approved" && loan.endDate < todayIso();
  const timeline = [
    { label: `Requested by ${loan.borrowerFirstName}`, at: loan.requestedAt },
    loan.approvedAt && { label: `Approved by ${loan.ownerFirstName}`, at: loan.approvedAt },
    loan.declinedAt && { label: "Declined", at: loan.declinedAt },
    loan.cancelledAt && { label: "Cancelled by borrower", at: loan.cancelledAt },
    loan.returnRequestedAt && { label: `${loan.borrowerFirstName} marked it as handed back`, at: loan.returnRequestedAt },
    loan.returnedAt && { label: `Return confirmed by ${loan.ownerFirstName}`, at: loan.returnedAt },
  ].filter((x): x is { label: string; at: number } => !!x);

  const back =
    loan.viewerRole === "owner"
      ? { href: "/dashboard/incoming-requests", label: "Incoming requests" }
      : loan.viewerRole === "admin"
        ? { href: "/admin/loans", label: "All loans" }
        : { href: "/dashboard/my-requests", label: "My requests" };

  return (
    <>
      <Button asChild variant="ghost" className="-ml-2 w-fit">
        <Link href={back.href}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" /> {back.label}
        </Link>
      </Button>

      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <CategoryTile category={loan.tool.category ?? "Other"} className="size-14" />
          <div className="flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-2xl"><h1>{loan.tool.name}</h1></CardTitle>
              <LoanStatusBadge status={loan.status} overdue={overdue} />
            </div>
            <CardDescription>
              {formatRange(loan.startDate, loan.endDate)} · lent by {loan.ownerFirstName} to {loan.borrowerFirstName}
            </CardDescription>
          </div>
          {loan.ownerIsTrusted && <TrustedBadge />}
        </CardHeader>
        {loan.viewerRole !== "admin" && (
          <CardContent>
            <LoanActions
              loanId={loan._id}
              status={loan.status}
              role={loan.viewerRole}
              toolName={loan.tool.name}
              returnRequestedAt={loan.returnRequestedAt}
            />
          </CardContent>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle><h2>Timeline</h2></CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="relative space-y-5 border-l pl-5">
              {timeline.map((t) => (
                <li key={t.label} className="relative">
                  <span className="absolute top-1.5 -left-[25px] size-2.5 rounded-full bg-primary" aria-hidden="true" />
                  <p className="text-sm font-medium">{t.label}</p>
                  <p className="text-xs text-muted-foreground">{formatTimestamp(t.at)}</p>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle><h2>Automation activity</h2></CardTitle>
            <CardDescription>Notifications and reminders sent for this loan.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActivityFeed activity={loan.activity} />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
