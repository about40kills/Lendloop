"use client";

import { useMutation, useQuery } from "convex/react";
import { AlarmClock, BellOff, Handshake, Hourglass, RotateCw, Users, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { errorMessage } from "@/lib/errors";
import { formatTimestamp, todayIso } from "@/lib/dates";

const ACTION_LABELS: Record<string, string> = {
  remove_listing: "Removed listing",
  set_trusted_lender: "Changed Trusted Lender",
  set_role: "Changed role",
  retry_notification: "Retried notification",
};

export default function AdminOverviewPage() {
  const stats = useQuery(api.admin.stats, { today: todayIso() });
  const health = useQuery(api.admin.automationHealth);
  const audit = useQuery(api.admin.recentAuditLog);
  const retry = useMutation(api.admin.retryNotification);
  const resolve = useMutation(api.admin.markWorkflowErrorResolved);

  return (
    <>
      <PageHeader title="Admin overview" description="Platform health, moderation and automation." />
      <section aria-label="Platform statistics" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Registered users" value={stats?.totalUsers} icon={Users} />
        <StatCard label="Tool listings" value={stats?.totalListings} icon={Wrench} />
        <StatCard label="Active loans" value={stats?.activeLoans} icon={Handshake} />
        <StatCard label="Pending requests" value={stats?.pendingRequests} icon={Hourglass} tone="warning" />
        <StatCard
          label="Overdue loans"
          value={stats?.overdueLoans}
          icon={AlarmClock}
          tone={stats?.overdueLoans ? "danger" : "default"}
        />
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Automation health</CardTitle>
            <CardDescription>Undelivered notifications and n8n workflow failures.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {health === undefined ? (
              <Skeleton className="h-24 w-full" />
            ) : health.undelivered.length === 0 && health.workflowErrors.every((e) => e.resolved) ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <BellOff aria-hidden="true" className="size-4" /> All notifications delivered. No open workflow errors.
              </p>
            ) : (
              <>
                {health.undelivered.length > 0 && (
                  <ul className="divide-y rounded-lg border">
                    {health.undelivered.map((e) => (
                      <li key={e._id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">{e.eventType.replaceAll("_", " ")}</p>
                          <p className="text-xs text-muted-foreground">
                            {e.attemptCount} attempt(s)
                            {e.lastAttemptAt ? ` · last ${formatTimestamp(e.lastAttemptAt)}` : ""}
                            {e.lastError ? ` · ${e.lastError}` : ""}
                          </p>
                        </div>
                        <Badge variant={e.deliveryStatus === "dead" ? "destructive" : "secondary"}>
                          {e.deliveryStatus === "dead" ? "Gave up" : "Retrying"}
                        </Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              await retry({ outboxId: e._id });
                              toast.success("Notification re-queued.");
                            } catch (err) {
                              toast.error(errorMessage(err));
                            }
                          }}
                        >
                          <RotateCw data-icon="inline-start" aria-hidden="true" /> Retry now
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                {health.workflowErrors.filter((e) => !e.resolved).length > 0 && (
                  <ul className="divide-y rounded-lg border">
                    {health.workflowErrors
                      .filter((e) => !e.resolved)
                      .map((e) => (
                        <li key={e._id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium">n8n: {e.workflowName}</p>
                            <p className="text-xs text-muted-foreground">
                              {e.errorSummary} · execution {e.executionId ?? "n/a"} · {e.failedAt}
                            </p>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => resolve({ errorId: e._id }).catch((err) => toast.error(errorMessage(err)))}
                          >
                            Mark resolved
                          </Button>
                        </li>
                      ))}
                  </ul>
                )}
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent admin activity</CardTitle>
            <CardDescription>Every administrative change is recorded.</CardDescription>
          </CardHeader>
          <CardContent>
            {audit === undefined ? (
              <Skeleton className="h-24 w-full" />
            ) : audit.length === 0 ? (
              <p className="text-sm text-muted-foreground">No administrative actions yet.</p>
            ) : (
              <ol className="space-y-3">
                {audit.map((entry) => (
                  <li key={entry._id} className="text-sm">
                    <p>
                      <span className="font-medium">{entry.actorName}</span> · {ACTION_LABELS[entry.action]}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {entry.details} · {formatTimestamp(entry.createdAt)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
