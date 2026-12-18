"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { PackageSearch } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { TOOL_CATEGORIES, type ToolCategory } from "../../../convex/lib/domain";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { CategoryTile } from "@/components/tools/category-icon";
import { EmptyState } from "@/components/common/empty-state";
import { cn } from "@/lib/utils";

/**
 * Public tool preview. Data comes from `tools.listPublic`, which returns
 * ONLY name and category — no owners, IDs or contact details.
 */
export function PublicToolBrowser() {
  const [category, setCategory] = useState<ToolCategory | undefined>(undefined);
  const tools = useQuery(api.tools.listPublic, { category });

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Filter by category" className="flex flex-wrap gap-2">
        {[undefined, ...TOOL_CATEGORIES].map((c) => {
          const active = c === category;
          return (
            <button
              key={c ?? "all"}
              type="button"
              aria-pressed={active}
              onClick={() => setCategory(c)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground hover:border-primary/40 hover:bg-accent",
              )}
            >
              {c ?? "All tools"}
            </button>
          );
        })}
      </div>

      {tools === undefined ? (
        <ul aria-busy="true" aria-label="Loading tools" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <li key={i}>
              <Skeleton className="h-[76px] rounded-xl" />
            </li>
          ))}
        </ul>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title={category ? `No ${category.toLowerCase()} tools yet` : "No tools listed yet"}
          description="Be the first neighbor to share something useful."
          action={
            <Button asChild>
              <Link href="/sign-up">List a tool</Link>
            </Button>
          }
        />
      ) : (
        <ul data-testid="public-tool-list" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool, i) => (
            <li
              key={`${tool.name}-${i}`}
              className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-xs"
            >
              <CategoryTile category={tool.category} />
              <div className="min-w-0">
                <p className="truncate font-medium text-foreground">{tool.name}</p>
                <p className="text-sm text-muted-foreground">{tool.category}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
