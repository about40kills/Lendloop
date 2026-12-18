"use client";

import { useState } from "react";
import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import { LOAN_STATUSES, type LoanStatus } from "../../../../convex/lib/domain";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/page-header";
import { LoanStatusBadge } from "@/components/loans/loan-status-badge";
import { LoadMore } from "@/components/admin/load-more";
import { formatRange, formatTimestamp, todayIso } from "@/lib/dates";

export default function AdminLoansPage() {
  const [status, setStatus] = useState<LoanStatus | "all">("all");
  const today = todayIso();
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.admin.listLoans,
    { status: status === "all" ? undefined : status },
    { initialNumItems: 25 },
  );

  return (
    <>
      <PageHeader
        title="All loans"
        description="Every borrowing request and loan on the platform."
        actions={
          <Select value={status} onValueChange={(v) => setStatus(v as LoanStatus | "all")}>
            <SelectTrigger aria-label="Filter by status" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              {LOAN_STATUSES.map((s) => (
                <SelectItem key={s} value={s} className="capitalize">
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Owner → Borrower</TableHead>
              <TableHead>Dates</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Requested</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {pageStatus === "LoadingFirstPage" ? (
              <TableRow>
                <TableCell colSpan={5}>
                  <Skeleton className="h-10 w-full" />
                </TableCell>
              </TableRow>
            ) : results.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">
                  No loans match this filter.
                </TableCell>
              </TableRow>
            ) : (
              results.map((loan) => (
                <TableRow key={loan._id}>
                  <TableCell>
                    <Link href={`/dashboard/loans/${loan._id}`} className="font-medium text-primary hover:underline">
                      {loan.toolName}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm">
                    {loan.ownerName} → {loan.borrowerName}
                  </TableCell>
                  <TableCell className="text-sm">{formatRange(loan.startDate, loan.endDate)}</TableCell>
                  <TableCell>
                    <LoanStatusBadge status={loan.status} overdue={loan.status === "approved" && loan.endDate < today} />
                    {loan.status === "approved" && loan.returnRequestedAt && (
                      <p className="mt-1 text-xs text-muted-foreground">Borrower says returned</p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatTimestamp(loan.requestedAt)}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <LoadMore status={pageStatus} loadMore={loadMore} />
    </>
  );
}
