"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { ArrowLeft, CalendarX2, PackageX } from "lucide-react";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/empty-state";
import { CategoryTile } from "@/components/tools/category-icon";
import { TrustedBadge } from "@/components/tools/trusted-badge";
import { RequestForm } from "@/components/loans/request-form";
import { formatRange, todayIso } from "@/lib/dates";

export default function ToolDetailPage() {
  const { toolId } = useParams<{ toolId: string }>();
  const tool = useQuery(api.tools.get, { toolId: toolId as Id<"tools"> });
  const today = todayIso();

  if (tool === undefined) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }
  if (tool === null) {
    return (
      <EmptyState
        icon={PackageX}
        title="Tool not available"
        description="This listing doesn't exist or is no longer being lent."
        action={
          <Button asChild variant="outline">
            <Link href="/dashboard/tools">Back to browse</Link>
          </Button>
        }
      />
    );
  }

  const upcoming = tool.bookedRanges.filter((r) => r.endDate >= today);

  return (
    <>
      <Button asChild variant="ghost" className="-ml-2 w-fit">
        <Link href="/dashboard/tools">
          <ArrowLeft data-icon="inline-start" aria-hidden="true" /> Back to browse
        </Link>
      </Button>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row items-start gap-4">
            <CategoryTile category={tool.category} className="size-14" />
            <div className="space-y-1">
              <CardTitle className="text-2xl"><h1>{tool.name}</h1></CardTitle>
              <CardDescription>
                {tool.category} · {tool.condition} condition
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="whitespace-pre-line text-foreground/90">
              {tool.description || "The owner hasn't added a description."}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-muted-foreground">Lent by {tool.isOwn ? "you" : tool.lender.firstName}</span>
              {tool.lender.isTrustedLender && <TrustedBadge />}
              <Badge variant={tool.availabilityStatus === "available" ? "outline" : "secondary"}>
                {tool.availabilityStatus === "available" ? "Available" : "Unavailable"}
              </Badge>
            </div>
            <div className="space-y-2">
              <h2 className="text-sm font-medium">Already booked</h2>
              {upcoming.length === 0 ? (
                <p className="text-sm text-muted-foreground">No upcoming bookings — all dates are open.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {upcoming.map((r) => (
                    <li key={`${r.startDate}-${r.endDate}`}>
                      <Badge variant="secondary">
                        <CalendarX2 data-icon="inline-start" aria-hidden="true" />
                        {formatRange(r.startDate, r.endDate)}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle><h2>{tool.isOwn ? "This is your listing" : "Request to borrow"}</h2></CardTitle>
            <CardDescription>
              {tool.isOwn
                ? "Manage it from My Listings. Requests appear under Incoming Requests."
                : "The owner will be notified and can approve or decline your request."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {tool.isOwn ? (
              <Button asChild variant="outline">
                <Link href="/dashboard/my-listings">Go to My Listings</Link>
              </Button>
            ) : (
              <>
                {tool.myPendingRequests.length > 0 && (
                  <div className="rounded-lg bg-secondary/60 p-3 text-sm">
                    You already have {tool.myPendingRequests.length} pending{" "}
                    {tool.myPendingRequests.length === 1 ? "request" : "requests"} for this tool:{" "}
                    {tool.myPendingRequests.map((r, i) => (
                      <span key={r._id}>
                        {i > 0 && ", "}
                        <Link className="underline" href={`/dashboard/loans/${r._id}`}>
                          {formatRange(r.startDate, r.endDate)}
                        </Link>
                      </span>
                    ))}
                  </div>
                )}
                <RequestForm toolId={tool._id} bookedRanges={tool.bookedRanges} />
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
