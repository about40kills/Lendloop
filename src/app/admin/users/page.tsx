"use client";

import { useMutation, usePaginatedQuery } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageHeader } from "@/components/common/page-header";
import { LoadMore } from "@/components/admin/load-more";
import { errorMessage } from "@/lib/errors";
import { formatTimestamp } from "@/lib/dates";

export default function AdminUsersPage() {
  const setTrusted = useMutation(api.admin.setTrustedLender);
  const { results, status, loadMore } = usePaginatedQuery(api.admin.listUsers, {}, { initialNumItems: 25 });

  return (
    <>
      <PageHeader
        title="Users"
        description="Registered members. Mark reliable lenders as Trusted Lenders."
      />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Member</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Listings</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Trusted Lender</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {status === "LoadingFirstPage" ? (
              <TableRow>
                <TableCell colSpan={5}>
                  <Skeleton className="h-10 w-full" />
                </TableCell>
              </TableRow>
            ) : (
              results.map((user) => (
                <TableRow key={user._id}>
                  <TableCell>
                    <p className="font-medium">
                      {user.name}
                      {user.isSample && <span className="ml-2 text-xs text-muted-foreground">(sample)</span>}
                    </p>
                    <p className="text-xs text-muted-foreground">{user.email}</p>
                  </TableCell>
                  <TableCell>
                    <Badge variant={user.role === "admin" ? "default" : "outline"}>
                      {user.role === "admin" ? "Admin" : "Member"}
                    </Badge>
                  </TableCell>
                  <TableCell className="tabular-nums">{user.listingCount}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatTimestamp(user.createdAt)}</TableCell>
                  <TableCell>
                    <Switch
                      checked={user.isTrustedLender}
                      aria-label={`Trusted Lender: ${user.name}`}
                      onCheckedChange={async (trusted) => {
                        try {
                          await setTrusted({ userId: user._id, trusted });
                          toast.success(`${user.name} is ${trusted ? "now" : "no longer"} a Trusted Lender.`);
                        } catch (e) {
                          toast.error(errorMessage(e));
                        }
                      }}
                    />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <LoadMore status={status} loadMore={loadMore} />
    </>
  );
}
