"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { PackageSearch } from "lucide-react";
import { api } from "../../../../convex/_generated/api";
import type { ToolCategory } from "../../../../convex/lib/domain";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/common/page-header";
import { EmptyState } from "@/components/common/empty-state";
import { CategoryFilter } from "@/components/tools/category-filter";
import { CategoryTile } from "@/components/tools/category-icon";
import { TrustedBadge } from "@/components/tools/trusted-badge";

export default function BrowseToolsPage() {
  const [category, setCategory] = useState<ToolCategory | undefined>();
  const tools = useQuery(api.tools.browse, { category });

  return (
    <>
      <PageHeader
        title="Browse tools"
        description="Everything your neighbors are currently lending."
        actions={<CategoryFilter value={category} onChange={setCategory} />}
      />
      {tools === undefined ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-44 rounded-xl" />
          ))}
        </div>
      ) : tools.length === 0 ? (
        <EmptyState
          icon={PackageSearch}
          title="No tools found"
          description={
            category ? `Nobody is lending ${category.toLowerCase()} tools right now.` : "No tools are listed yet."
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {tools.map((tool) => (
            <li key={tool._id}>
              <Link href={`/dashboard/tools/${tool._id}`} className="group block h-full">
                <Card className="h-full transition-shadow group-hover:shadow-md group-focus-visible:ring-3 group-focus-visible:ring-ring/50">
                  <CardContent className="flex h-full flex-col gap-3">
                    <div className="flex items-start gap-3">
                      <CategoryTile category={tool.category} />
                      <div className="min-w-0 flex-1">
                        <h2 className="truncate font-semibold">{tool.name}</h2>
                        <p className="text-sm text-muted-foreground">
                          {tool.category} · {tool.condition}
                        </p>
                      </div>
                      {tool.isOwn ? (
                        <Badge variant="secondary">Yours</Badge>
                      ) : (
                        <Badge variant="outline" className="border-primary/30 text-primary">
                          Available
                        </Badge>
                      )}
                    </div>
                    <p className="line-clamp-2 flex-1 text-sm text-muted-foreground">
                      {tool.description || "No description provided."}
                    </p>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Lent by {tool.lender.firstName}</span>
                      {tool.lender.isTrustedLender && <TrustedBadge />}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
