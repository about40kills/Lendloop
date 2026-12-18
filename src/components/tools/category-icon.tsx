import { Car, CookingPot, Drill, Package, Shovel, SprayCan, Tent, type LucideIcon } from "lucide-react";
import type { ToolCategory } from "../../../convex/lib/domain";
import { cn } from "@/lib/utils";

const ICONS: Record<ToolCategory, LucideIcon> = {
  "Power Tools": Drill,
  Garden: Shovel,
  Kitchen: CookingPot,
  Camping: Tent,
  Automotive: Car,
  Cleaning: SprayCan,
  Other: Package,
};

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  const Icon = ICONS[category as ToolCategory] ?? Package;
  return <Icon aria-hidden="true" className={cn("size-5", className)} />;
}

export function CategoryTile({ category, className }: { category: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-secondary text-primary",
        className,
      )}
    >
      <CategoryIcon category={category} />
    </span>
  );
}
