"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { Pencil, Plus, Trash2, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { CategoryTile } from "@/components/tools/category-icon";
import { ToolFormDialog, type ToolFormValues } from "@/components/tools/tool-form-dialog";
import { errorMessage } from "@/lib/errors";

export default function MyListingsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tools = useQuery(api.tools.myListings);
  const remove = useMutation(api.tools.remove);
  const [creating, setCreating] = useState(searchParams.get("new") === "1");
  const [editing, setEditing] = useState<{ id: Id<"tools">; values: ToolFormValues } | null>(null);

  function closeCreate(open: boolean) {
    setCreating(open);
    if (!open && searchParams.get("new")) router.replace("/dashboard/my-listings");
  }

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you're lending to the neighborhood."
        actions={
          <Button size="lg" onClick={() => setCreating(true)}>
            <Plus data-icon="inline-start" aria-hidden="true" /> List a tool
          </Button>
        }
      />

      {tools === undefined ? (
        <div className="space-y-3" aria-busy="true">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-24 w-full rounded-xl" />
          ))}
        </div>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={Wrench}
          title="You haven't listed any tools"
          description="Share something you rarely use — you approve every request."
          action={<Button onClick={() => setCreating(true)}>List your first tool</Button>}
        />
      ) : (
        <ul className="space-y-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Card>
                <CardContent className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <CategoryTile category={tool.category} />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{tool.name}</h2>
                      <Badge variant={tool.availabilityStatus === "available" ? "outline" : "secondary"}>
                        {tool.availabilityStatus === "available" ? "Available" : "Paused"}
                      </Badge>
                      {tool.activeLoanCount > 0 && <Badge>Lent out</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {tool.category} · {tool.condition}
                      {tool.pendingRequestCount > 0 && (
                        <>
                          {" · "}
                          <Link href="/dashboard/incoming-requests" className="font-medium text-primary underline">
                            {tool.pendingRequestCount} pending {tool.pendingRequestCount === 1 ? "request" : "requests"}
                          </Link>
                        </>
                      )}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      onClick={() =>
                        setEditing({
                          id: tool._id,
                          values: {
                            name: tool.name,
                            category: tool.category,
                            condition: tool.condition,
                            description: tool.description,
                            availabilityStatus: tool.availabilityStatus === "available" ? "available" : "unavailable",
                          },
                        })
                      }
                    >
                      <Pencil data-icon="inline-start" aria-hidden="true" /> Edit
                    </Button>
                    <ConfirmDialog
                      trigger={
                        <Button variant="destructive" aria-label={`Delete ${tool.name}`}>
                          <Trash2 data-icon="inline-start" aria-hidden="true" /> Delete
                        </Button>
                      }
                      title={`Delete "${tool.name}"?`}
                      description={
                        tool.pendingRequestCount > 0
                          ? `The ${tool.pendingRequestCount} pending request(s) will be declined and the borrowers notified. This can't be undone.`
                          : "The listing will be removed from LendLoop. This can't be undone."
                      }
                      confirmLabel="Delete listing"
                      onConfirm={async () => {
                        try {
                          await remove({ toolId: tool._id });
                          toast.success("Listing deleted.");
                        } catch (e) {
                          toast.error(errorMessage(e));
                        }
                      }}
                    />
                  </div>
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <ToolFormDialog open={creating} onOpenChange={closeCreate} />
      {editing && (
        <ToolFormDialog
          key={editing.id}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          toolId={editing.id}
          initial={editing.values}
        />
      )}
    </>
  );
}
