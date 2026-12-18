import { BadgeCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function TrustedBadge() {
  return (
    <Badge variant="outline" className="border-primary/30 text-primary" title="Verified by LendLoop admins">
      <BadgeCheck data-icon="inline-start" aria-hidden="true" />
      Trusted Lender
    </Badge>
  );
}
