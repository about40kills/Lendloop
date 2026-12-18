"use client";

import { useState } from "react";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/common/page-header";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { TrustedBadge } from "@/components/tools/trusted-badge";
import { LoadMore } from "@/components/admin/load-more";
import { errorMessage } from "@/lib/errors";
import { formatTimestamp } from "@/lib/dates";

type StatusFilter = "available" | "unavailable" | "removed" | "all";

export default function AdminListingsPage() {
  const [status, setStatus] = useState<StatusFilter>("all");
  const [reason, setReason] = useState("");
  const removeListing = useMutation(api.admin.removeListing);
  const { results, status: pageStatus, loadMore } = usePaginatedQuery(
    api.admin.listTools,
    { status: status === "all" ? undefined : status },
    { initialNumItems: 25 },
  );

  return (
    <>
      <PageHeader
        title="All listings"
        description="Moderate tool listings across LendLoop."
        actions={
          <Select value={status} onValueChange={(v) => setStatus(v as StatusFilter)}>
            <SelectTrigger aria-label="Filter by status" className="w-44">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="available">Available</SelectItem>
              <SelectItem value="unavailable">Paused</SelectItem>
              <SelectItem value="removed">Removed</SelectItem>
            </SelectContent>
          </Select>
        }
      />
      <div className="overflow-x-auto rounded-xl border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tool</TableHead>
              <TableHead>Owner</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Listed</TableHead>
              <TableHead className="text-right">Actions</TableHead>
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
                  No listings match this filter.
                </TableCell>
              </TableRow>
            ) : (
              results.map((tool) => (
                <TableRow key={tool._id}>
                  <TableCell>
                    <p className="font-medium">{tool.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {tool.category} · {tool.condition}
                      {tool.isSample && " · sample data"}
                    </p>
                  </TableCell>
                  <TableCell>
                    {tool.owner ? (
                      <div className="space-y-1">
                        <p>{tool.owner.name}</p>
                        <p className="text-xs text-muted-foreground">{tool.owner.email}</p>
                        {tool.owner.isTrustedLender && <TrustedBadge />}
                      </div>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        tool.availabilityStatus === "removed"
                          ? "destructive"
                          : tool.availabilityStatus === "available"
                            ? "outline"
                            : "secondary"
                      }
                    >
                      {tool.availabilityStatus}
                    </Badge>
                    {tool.removedReason && (
                      <p className="mt-1 max-w-48 text-xs text-muted-foreground">{tool.removedReason}</p>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatTimestamp(tool.createdAt)}</TableCell>
                  <TableCell className="text-right">
                    {tool.availabilityStatus !== "removed" && (
                      <ConfirmDialog
                        trigger={
                          <Button variant="destructive" size="sm" aria-label={`Remove ${tool.name}`}>
                            <Trash2 data-icon="inline-start" aria-hidden="true" /> Remove
                          </Button>
                        }
                        title={`Remove "${tool.name}"?`}
                        description="Pending requests will be declined and borrowers notified. Any active loan stays open so the return can be confirmed. This action is audited."
                        confirmLabel="Remove listing"
                        onConfirm={async () => {
                          try {
                            await removeListing({ toolId: tool._id, reason });
                            toast.success("Listing removed.");
                            setReason("");
                          } catch (e) {
                            toast.error(errorMessage(e));
                            return false;
                          }
                        }}
                      >
                        <div className="space-y-2">
                          <Label htmlFor={`reason-${tool._id}`}>Reason (recorded in the audit log)</Label>
                          <Textarea
                            id={`reason-${tool._id}`}
                            value={reason}
                            maxLength={300}
                            onChange={(e) => setReason(e.target.value)}
                            placeholder="e.g. Prohibited item"
                          />
                        </div>
                      </ConfirmDialog>
                    )}
                  </TableCell>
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
