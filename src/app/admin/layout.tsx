import { Suspense } from "react";
import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";

export const metadata: Metadata = { title: "Admin" };

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <Suspense>
      <AppShell area="admin">{children}</AppShell>
    </Suspense>
  );
}
