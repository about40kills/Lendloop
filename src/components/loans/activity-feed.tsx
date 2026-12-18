import { BellRing, CircleAlert, CircleCheck, Clock } from "lucide-react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import { formatTimestamp } from "@/lib/dates";
import { cn } from "@/lib/utils";

type Activity = FunctionReturnType<typeof api.loans.get>["activity"][number];

const STATUS = {
  pending: { icon: Clock, label: "Queued", className: "text-muted-foreground" },
  sent: { icon: CircleCheck, label: "Delivered", className: "text-primary" },
  recorded: { icon: BellRing, label: "Recorded", className: "text-primary" },
  failed: { icon: CircleAlert, label: "Delivery failed — will retry", className: "text-destructive" },
} as const;

/** User-visible automation history. Never shows payloads or signatures. */
export function ActivityFeed({ activity }: { activity: Activity[] }) {
  if (activity.length === 0) {
    return <p className="text-sm text-muted-foreground">No automated notifications yet.</p>;
  }
  return (
    <ol className="space-y-4" aria-label="Automation activity">
      {activity.map((a) => {
        const s = STATUS[a.status];
        return (
          <li key={a._id} className="flex gap-3">
            <s.icon aria-hidden="true" className={cn("mt-0.5 size-5 shrink-0", s.className)} />
            <div className="space-y-0.5">
              <p className="text-sm font-medium">{a.description}</p>
              <p className="text-xs text-muted-foreground">
                <span className={s.className}>{s.label}</span> · {formatTimestamp(a.sentAt ?? a.createdAt)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
