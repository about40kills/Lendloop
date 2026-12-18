import Link from "next/link";
import {
  ArrowRight,
  BadgeCheck,
  BellRing,
  CalendarCheck,
  HandCoins,
  Leaf,
  PackagePlus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { PublicToolBrowser } from "@/components/public/public-tool-browser";
import { CategoryTile } from "@/components/tools/category-icon";

const STEPS = [
  {
    icon: PackagePlus,
    title: "List what you own",
    body: "Add the drill, tent or pressure washer that spends most of the year in a cupboard.",
  },
  {
    icon: Search,
    title: "Request what you need",
    body: "Pick a tool and the dates you need it. The owner is notified automatically.",
  },
  {
    icon: CalendarCheck,
    title: "Borrow and return",
    body: "Once approved, collect it, use it, and hand it back. The owner confirms the return.",
  },
];

const BENEFITS = [
  {
    icon: HandCoins,
    title: "Save money",
    body: "Why buy a tile cutter for one bathroom? Borrow it from someone two streets away.",
  },
  {
    icon: Leaf,
    title: "Waste less",
    body: "Fewer duplicate purchases means less clutter, packaging and landfill.",
  },
  {
    icon: Users,
    title: "Know your neighbors",
    body: "Every loan is a small hello. Communities that share are communities that help.",
  },
  {
    icon: ShieldCheck,
    title: "Stay in control",
    body: "You approve every request and confirm every return. Your contact details stay private.",
  },
];

export default function HomePage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-16 pb-20 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:pt-24">
          <div className="space-y-7">
            <p className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-accent px-3 py-1 text-sm text-accent-foreground">
              <Leaf aria-hidden="true" className="size-4" /> Neighborhood tool sharing
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-6xl">
              Borrow what you need.{" "}
              <span className="text-primary">Lend what you don&apos;t.</span>
            </h1>
            <p className="max-w-xl text-lg text-muted-foreground">
              LendLoop connects neighbors who own tools with neighbors who need them for a
              weekend. Fewer purchases, less clutter, and a friendlier street.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg" className="h-11 px-5 text-base">
                <Link href="/sign-in">
                  Sign in to lend or borrow <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="h-11 px-5 text-base">
                <a href="#tools">Browse available tools</a>
              </Button>
            </div>
          </div>

          {/* Illustrative loan card (decorative) */}
          <div aria-hidden="true" className="relative mx-auto w-full max-w-md">
            <div className="absolute -top-6 -right-4 size-40 rounded-full bg-highlight/25 blur-2xl" />
            <div className="absolute -bottom-8 -left-6 size-48 rounded-full bg-primary/15 blur-2xl" />
            <div className="relative space-y-4 rounded-2xl border bg-card p-6 shadow-lg">
              <div className="flex items-center gap-4">
                <CategoryTile category="Power Tools" className="size-14" />
                <div>
                  <p className="font-semibold">Cordless Drill</p>
                  <p className="text-sm text-muted-foreground">Power Tools · Good condition</p>
                </div>
              </div>
              <div className="rounded-xl bg-secondary/70 p-4 text-sm">
                <p className="font-medium text-secondary-foreground">Request for Sat – Mon</p>
                <p className="text-muted-foreground">Sam would like to borrow this for 3 days.</p>
              </div>
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-sm text-primary">
                  <BadgeCheck className="size-4" /> Trusted Lender
                </span>
                <span className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground">
                  Approve
                </span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
                <BellRing className="size-3.5 text-highlight" /> Owner notified automatically
              </div>
            </div>
          </div>
        </section>

        {/* Live tools */}
        <section id="tools" className="scroll-mt-20 border-y bg-card/60 py-16">
          <div className="mx-auto max-w-6xl space-y-8 px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="space-y-2">
                <h2 className="text-3xl font-semibold tracking-tight">Available in your neighborhood</h2>
                <p className="text-muted-foreground">
                  A live look at what neighbors are sharing. Sign in to see details and request a tool.
                </p>
              </div>
              <Button asChild variant="link" className="px-0">
                <Link href="/sign-in">
                  See full details <ArrowRight data-icon="inline-end" aria-hidden="true" />
                </Link>
              </Button>
            </div>
            <PublicToolBrowser />
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="mx-auto max-w-6xl scroll-mt-20 space-y-10 px-4 py-20 sm:px-6">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
            <p className="text-muted-foreground">Three steps from &ldquo;I wish I had a…&rdquo; to done.</p>
          </div>
          <ol className="grid gap-6 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="relative space-y-3 rounded-2xl border bg-card p-6">
                <span className="text-sm font-medium text-highlight-foreground">Step {i + 1}</span>
                <step.icon aria-hidden="true" className="size-7 text-primary" />
                <h3 className="text-lg font-semibold">{step.title}</h3>
                <p className="text-sm text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Community benefits */}
        <section id="community" className="scroll-mt-20 bg-secondary/50 py-20">
          <div className="mx-auto max-w-6xl space-y-10 px-4 sm:px-6">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-3xl font-semibold tracking-tight">Better for your street</h2>
              <p className="text-muted-foreground">
                Most household tools spend nearly all of their life in storage. Let&apos;s change that.
              </p>
            </div>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {BENEFITS.map((b) => (
                <li key={b.title} className="space-y-3">
                  <span className="flex size-11 items-center justify-center rounded-xl bg-card text-primary shadow-xs">
                    <b.icon aria-hidden="true" className="size-5" />
                  </span>
                  <h3 className="font-semibold">{b.title}</h3>
                  <p className="text-sm text-muted-foreground">{b.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* CTA */}
        <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
          <div className="flex flex-col items-start gap-6 rounded-3xl bg-primary px-8 py-12 text-primary-foreground sm:px-12 md:flex-row md:items-center md:justify-between">
            <div className="space-y-2">
              <h2 className="text-3xl font-semibold tracking-tight">Got a shed full of tools?</h2>
              <p className="max-w-lg text-primary-foreground/80">
                List your first tool in under a minute. You decide who borrows it and when.
              </p>
            </div>
            <Button asChild size="lg" variant="secondary" className="h-11 px-5 text-base">
              <Link href="/sign-up">
                Start lending <ArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
