import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { Logo } from "@/components/layout/logo";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Clerk's <SignIn>/<SignUp> read the URL at runtime, so with Cache Components
 * they stream in behind a Suspense boundary while the shell prerenders.
 */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 bg-background px-4 py-12">
      <Link href="/" aria-label="LendLoop home">
        <Logo />
      </Link>
      <Suspense fallback={<Skeleton className="h-[480px] w-full max-w-[400px] rounded-xl" />}>
        {children}
      </Suspense>
    </main>
  );
}
