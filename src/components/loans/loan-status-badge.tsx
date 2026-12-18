import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { LoanStatus } from "../../../convex/lib/domain";

const STYLES: Record<LoanStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-highlight/20 text-highlight-foreground" },
  approved: { label: "Active loan", className: "bg-primary text-primary-foreground" },
  declined: { label: "Declined", className: "bg-destructive/10 text-destructive" },
  returned: { label: "Returned", className: "bg-accent text-accent-foreground" },
  cancelled: { label: "Cancelled", className: "bg-muted text-muted-foreground" },
};

export function LoanStatusBadge({
  status,
  overdue = false,
  className,
}: {
  status: LoanStatus;
  overdue?: boolean;
  className?: string;
}) {
  if (status === "approved" && overdue) {
    return <Badge className={cn("bg-destructive text-white", className)}>Overdue</Badge>;
  }
  const style = STYLES[status];
  return <Badge className={cn(style.className, className)}>{style.label}</Badge>;
}
