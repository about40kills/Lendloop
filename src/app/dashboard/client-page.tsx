"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { AlarmClock, ArrowLeftRight, Clock, Handshake, Inbox, Plus, Search, Wrench } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { EmptyState } from "@/components/common/empty-state";
import { LoanStatusBadge } from "@/components/loans/loan-status-badge";
import { useMe } from "@/components/dashboard/app-shell";
import { formatRange, formatTimestamp, todayIso } from "@/lib/dates";

export default function DashboardOverviewPage() {
  const me = useMe();
  const today = todayIso();
  const summary = useQuery(api.loans.dashboardSummary, { today });

  return (
    <>
      <PageHeader
        title={`Welcome back, ${me.name.split(" ")[0]}`}
        description="Here's what's happening with your tools and loans."
        actions={
          <>
            <Button asChild variant="outline" size="lg">
              <Link href="/dashboard/tools">
                <Search data-icon="inline-start" aria-hidden="true" /> Browse
              </Link>
            </Button>
            <Button asChild size="lg">
              <Link href="/dashboard/my-listings?new=1">
                <Plus data-icon="inline-start" aria-hidden="true" /> List a tool
              </Link>
            </Button>
          </>
        }
      />

      {summary && summary.overdueBorrowed > 0 && (
        <div
          role="alert"
          className="flex items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm"
        >
          <AlarmClock aria-hidden="true" className="size-5 text-destructive" />
          <p>
            You have <strong>{summary.overdueBorrowed}</strong> overdue{" "}
            {summary.overdueBorrowed === 1 ? "loan" : "loans"}. Please return{" "}
            {summary.overdueBorrowed === 1 ? "it" : "them"} and let the owner know.
          </p>
          <Button asChild variant="outline" size="sm" className="ml-auto">
            <Link href="/dashboard/my-requests">View</Link>
          </Button>
        </div>
      )}

      <section aria-label="Summary" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active listings" value={summary?.activeListings} icon={Wrench} />
        <StatCard
          label="Pending incoming requests"
          value={summary?.pendingIncoming}
          icon={Inbox}
          tone={summary?.pendingIncoming ? "warning" : "default"}
        />
        <StatCard label="Active loans" value={summary?.activeLoans} icon={Handshake} />
        <StatCard label="Outstanding requests" value={summary?.outstandingRequests} icon={Clock} />
      </section>

      <Card>
        <CardHeader>
          <CardTitle>Recent activity</CardTitle>
          <CardDescription>The latest changes to loans you&apos;re part of.</CardDescription>
        </CardHeader>
        <CardContent>
          {summary === undefined ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : summary === null || summary.recentActivity.length === 0 ? (
            <EmptyState
              icon={ArrowLeftRight}
              title="No activity yet"
              description="Borrow a tool or list one of your own to get started."
            />
          ) : (
            <ul className="divide-y">
              {summary.recentActivity.map((item) => (
                <li key={item._id}>
                  <Link
                    href={`/dashboard/loans/${item._id}`}
                    className="flex flex-col gap-1 py-3 hover:bg-muted/40 sm:flex-row sm:items-center sm:justify-between sm:px-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {item.direction === "lending" ? "Lending" : "Borrowing"}: {item.toolName}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {formatRange(item.startDate, item.endDate)} · updated {formatTimestamp(item.updatedAt)}
                      </p>
                    </div>
                    <LoanStatusBadge status={item.status} overdue={item.endDate < today} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
