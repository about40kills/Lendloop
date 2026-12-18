"use client";

import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/common/empty-state";
import { LoanList, type LoanListItem } from "@/components/loans/loan-list";

const GROUPS = [
  { value: "pending", label: "Pending", match: (l: LoanListItem) => l.status === "pending" },
  { value: "active", label: "Active", match: (l: LoanListItem) => l.status === "approved" },
  {
    value: "past",
    label: "Past",
    match: (l: LoanListItem) => ["declined", "returned", "cancelled"].includes(l.status),
  },
] as const;

/** Pending / Active / Past tabs shared by My Requests and Incoming Requests. */
export function LoanTabsPage({
  loans,
  role,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  emptyAction,
}: {
  loans: LoanListItem[] | undefined;
  role: "owner" | "borrower";
  emptyIcon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
  emptyAction?: ReactNode;
}) {
  if (loans === undefined) {
    return (
      <div className="space-y-3" aria-busy="true">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-24 w-full rounded-xl" />
        ))}
      </div>
    );
  }
  if (loans.length === 0) {
    return <EmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }
  const defaultTab = GROUPS.find((g) => loans.some(g.match))?.value ?? "pending";
  return (
    <Tabs defaultValue={defaultTab} className="space-y-4">
      <TabsList>
        {GROUPS.map((g) => (
          <TabsTrigger key={g.value} value={g.value}>
            {g.label} ({loans.filter(g.match).length})
          </TabsTrigger>
        ))}
      </TabsList>
      {GROUPS.map((g) => {
        const items = loans.filter(g.match);
        return (
          <TabsContent key={g.value} value={g.value}>
            {items.length === 0 ? (
              <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
                Nothing here.
              </p>
            ) : (
              <LoanList loans={items} role={role} />
            )}
          </TabsContent>
        );
      })}
    </Tabs>
  );
}
