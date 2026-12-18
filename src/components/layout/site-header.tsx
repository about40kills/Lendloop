"use client";

import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/layout/logo";

export function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur">
      <nav
        aria-label="Main"
        className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6"
      >
        <Link href="/" aria-label="LendLoop home">
          <Logo />
        </Link>
        <div className="hidden items-center gap-6 text-sm text-muted-foreground md:flex">
          <a href="#tools" className="hover:text-foreground">Browse tools</a>
          <a href="#how-it-works" className="hover:text-foreground">How it works</a>
          <a href="#community" className="hover:text-foreground">Community</a>
        </div>
        <div className="flex items-center gap-2">
          <Show when="signed-out">
            <SignInButton mode="redirect">
              <Button variant="ghost" size="lg">Sign in</Button>
            </SignInButton>
            <Button asChild size="lg" className="px-4">
              <Link href="/sign-up">Join LendLoop</Link>
            </Button>
          </Show>
          <Show when="signed-in">
            <Button asChild size="lg" className="px-4">
              <Link href="/dashboard">Open dashboard</Link>
            </Button>
            <UserButton />
          </Show>
        </div>
      </nav>
    </header>
  );
}
