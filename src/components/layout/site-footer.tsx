import Link from "next/link";
import { Logo } from "@/components/layout/logo";

export function SiteFooter() {
  return (
    <footer className="border-t bg-secondary/40">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="space-y-2">
          <Logo />
          <p className="text-sm text-muted-foreground">Borrow what you need. Lend what you don&apos;t.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <a href="#tools" className="hover:text-foreground">Browse tools</a>
          <a href="#how-it-works" className="hover:text-foreground">How it works</a>
          <Link href="/sign-in" className="hover:text-foreground">Sign in</Link>
          <Link href="/sign-up" className="hover:text-foreground">Create account</Link>
        </nav>
      </div>
      <p className="pb-8 text-center text-xs text-muted-foreground">
        LendLoop is a fictional company built as a technical demonstration.
      </p>
    </footer>
  );
}
