import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  return (
    <Suspense>
      <AppShell area="dashboard">{children}</AppShell>
    </Suspense>
  );
}
