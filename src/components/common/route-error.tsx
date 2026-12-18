"use client";

import { useEffect } from "react";
import { TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/empty-state";
import { errorMessage } from "@/lib/errors";

/** Shared error boundary UI. Shows our safe messages only, never stack traces. */
export function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <EmptyState
      icon={TriangleAlert}
      title="We couldn't load this page"
      description={errorMessage(error, "Something went wrong while loading. Please try again.")}
      action={<Button onClick={() => retry()}>Try again</Button>}
    />
  );
}
