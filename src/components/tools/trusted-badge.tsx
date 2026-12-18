import { BadgeCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function TrustedBadge({ className }: { className?: string }) {
  return (
    <Badge
      variant="outline"
      className={cn("border-primary/30 text-primary", className)}
      title="Verified by LendLoop admins"
    >
      <BadgeCheck data-icon="inline-start" aria-hidden="true" />
      Trusted Lender
    </Badge>
  );
}
