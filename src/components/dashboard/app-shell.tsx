"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { UserButton } from "@clerk/nextjs";
import { AuthLoading, Authenticated, Unauthenticated, useQuery } from "convex/react";
import {
  ArrowLeftRight,
  Inbox,
  LayoutDashboard,
  ListChecks,
  Menu,
  Package,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Users,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { FunctionReturnType } from "convex/server";
import { Logo } from "@/components/layout/logo";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/common/empty-state";
import { TrustedBadge } from "@/components/tools/trusted-badge";
import { cn } from "@/lib/utils";

export type Me = NonNullable<FunctionReturnType<typeof api.users.me>>;

const MeContext = createContext<Me | null>(null);

/** The signed-in user's profile. Only usable inside <AppShell>. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe must be used inside <AppShell>");
  return me;
}

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean };

const DASHBOARD_NAV: NavItem[] = [
  { href: "/dashboard", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/dashboard/tools", label: "Browse Tools", icon: Search },
  { href: "/dashboard/my-listings", label: "My Listings", icon: Wrench },
  { href: "/dashboard/my-requests", label: "My Requests", icon: ArrowLeftRight },
  { href: "/dashboard/incoming-requests", label: "Incoming Requests", icon: Inbox },
  { href: "/dashboard/account", label: "Account", icon: Settings },
];

const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Admin overview", icon: Shield, exact: true },
  { href: "/admin/listings", label: "All listings", icon: Package },
  { href: "/admin/loans", label: "All loans", icon: ListChecks },
  { href: "/admin/users", label: "Users", icon: Users },
];

function NavLinks({ items, onNavigate }: { items: NavItem[]; onNavigate?: () => void }) {
  const pathname = usePathname();
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const active = item.exact ? pathname === item.href : pathname.startsWith(item.href);
        return (
          <li key={item.href}>
            <Link
              href={item.href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )}
            >
              <item.icon aria-hidden="true" className="size-4" />
              {item.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SidebarContent({ me, onNavigate }: { me: Me; onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Link href="/" aria-label="LendLoop home" className="px-2 pt-1">
        <Logo />
      </Link>
      <nav aria-label="Dashboard" className="flex-1 space-y-6">
        <NavLinks items={DASHBOARD_NAV} onNavigate={onNavigate} />
        {me.role === "admin" && (
          <div className="space-y-2">
            <p className="px-3 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Administration
            </p>
            <NavLinks items={ADMIN_NAV} onNavigate={onNavigate} />
          </div>
        )}
      </nav>
      <div className="flex items-center gap-3 rounded-xl border bg-card p-3">
        <UserButton />
        <div className="min-w-0 text-sm">
          <p className="truncate font-medium">{me.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {me.role === "admin" ? "Administrator" : "Member"}
          </p>
        </div>
      </div>
      {me.isTrustedLender && (
        <div className="px-1">
          <TrustedBadge />
        </div>
      )}
    </div>
  );
}

function ShellSkeleton() {
  return (
    <div className="flex min-h-screen">
      <div className="hidden w-64 border-r bg-sidebar p-4 lg:block">
        <Skeleton className="h-8 w-32" />
        <div className="mt-8 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
      </div>
      <div className="flex-1 space-y-4 p-6 lg:p-10" aria-busy="true" aria-label="Loading">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-32 w-full" />
      </div>
    </div>
  );
}

function SignedInShell({ area, children }: { area: "dashboard" | "admin"; children: ReactNode }) {
  const me = useQuery(api.users.me);
  const [mobileOpen, setMobileOpen] = useState(false);

  // undefined = loading; null = signed in but the Convex record is still
  // being created by <UserSync/> (a brief race right after sign-up).
  if (me === undefined || me === null) return <ShellSkeleton />;

  return (
    <MeContext.Provider value={me}>
      <div className="flex min-h-screen">
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 border-r bg-sidebar lg:block">
          <SidebarContent me={me} />
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-background/90 px-4 backdrop-blur lg:hidden">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Open navigation">
                  <Menu />
                </Button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 bg-sidebar p-0">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <SidebarContent me={me} onNavigate={() => setMobileOpen(false)} />
              </SheetContent>
            </Sheet>
            <Logo compact />
            <UserButton />
          </header>
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-10">
            {area === "admin" && me.role !== "admin" ? (
              <EmptyState
                icon={ShieldAlert}
                title="Administrators only"
                description="You don't have access to this area. If you think this is a mistake, contact a LendLoop administrator."
                action={
                  <Button asChild variant="outline">
                    <Link href="/dashboard">Back to dashboard</Link>
                  </Button>
                }
              />
            ) : (
              children
            )}
          </main>
        </div>
      </div>
    </MeContext.Provider>
  );
}

/**
 * Wraps every authenticated page. The proxy already redirects anonymous
 * visitors; this additionally waits for Convex to validate the Clerk token
 * before any authenticated query runs.
 */
export function AppShell({ area, children }: { area: "dashboard" | "admin"; children: ReactNode }) {
  return (
    <>
      <AuthLoading>
        <ShellSkeleton />
      </AuthLoading>
      <Unauthenticated>
        <div className="flex min-h-screen items-center justify-center p-6">
          <EmptyState
            icon={ShieldAlert}
            title="Please sign in"
            description="You need to be signed in to use LendLoop."
            action={
              <Button asChild>
                <Link href="/sign-in">Sign in</Link>
              </Button>
            }
          />
        </div>
      </Unauthenticated>
      <Authenticated>
        <SignedInShell area={area}>{children}</SignedInShell>
      </Authenticated>
    </>
  );
}
