import { cn } from "@/lib/utils";

/** LendLoop wordmark: two interlocking loops (lend + borrow). */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2 font-semibold text-primary", className)}>
      <svg viewBox="0 0 32 32" aria-hidden="true" className="size-7 shrink-0">
        <rect width="32" height="32" rx="8" className="fill-primary" />
        <circle cx="12.5" cy="16" r="5.5" fill="none" strokeWidth="2.6" className="stroke-primary-foreground" />
        <circle cx="19.5" cy="16" r="5.5" fill="none" strokeWidth="2.6" className="stroke-highlight" />
      </svg>
      {!compact && <span className="text-lg tracking-tight">LendLoop</span>}
    </span>
  );
}
