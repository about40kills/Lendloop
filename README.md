# LendLoop

A neighborhood tool-lending app. Members list tools they rarely use, neighbors
request them for specific dates, and the owner approves, lends and confirms the
return. Notifications and overdue reminders run through n8n. Administrators can
moderate listings and see the health of the automation.

**Live demo:** https://lendloop-swart.vercel.app (see [Live demo](#live-demo) for what to expect)

**Stack:** Next.js 16 (App Router) · React 19 · Clerk (authentication) · Convex
(database, server functions, scheduling) · n8n (email automation) · Tailwind 4 +
shadcn/ui · Zod · Vitest · Playwright

---

## Contents

1. [Features](#features)
2. [Screenshots](#screenshots)
3. [Architecture](#architecture)
4. [Borrowing rules](#borrowing-rules)
5. [Security and privacy](#security-and-privacy)
6. [Notifications and automation](#notifications-and-automation)
7. [Local setup](#local-setup)
8. [Testing](#testing)
9. [Project structure](#project-structure)
10. [Design decisions and trade-offs](#design-decisions-and-trade-offs)
11. [Deployment](#deployment) ([Live demo](#live-demo))
12. [Further documentation](#further-documentation)
13. [Known limitations](#known-limitations)

---

## Features

**Public site**: landing page and a browsable catalogue of available tools,
with no sign-in needed.

**Members** (`/dashboard`)
- List, edit, pause and delete tools (name, category, condition, description).
- Browse tools, see dates that are already booked, and request a date range.
- **My Requests**: track their own requests, cancel pending ones, and mark a
  tool as handed back.
- **Incoming Requests**: approve or decline requests for their tools and
  confirm returns.
- Loan detail page with a status timeline and an "Automation activity" feed
  showing which emails and reminders were sent.
- All lists update live through Convex subscriptions, with no refresh needed.

**Administrators** (`/admin`)
- Overview: users, listings, active loans, pending requests, overdue loans.
- Moderate listings: remove one with a reason, which notifies borrowers with
  pending requests.
- See all loans and users, and grant or revoke the **Trusted Lender** badge.
- Automation health: failed or dead notifications with a retry button, plus n8n
  workflow errors that can be marked resolved.
- Removing listings, changing Trusted Lender and retrying notifications are
  written to an audit log, shown on the overview.

---

## Screenshots

Captured from the running app by `tests/e2e/screenshots.spec.ts`
(`CAPTURE_SCREENSHOTS=1 npx playwright test screenshots --project desktop-chromium`).
Email addresses and test-account names are replaced before capture.

| | |
|---|---|
| ![Landing page](docs/screenshots/01-landing.png) Public landing page: tool names and categories only | ![Browse tools](docs/screenshots/04-browse-tools.png) Members browse tools (lender first name and Trusted badge) |
| ![Request form](docs/screenshots/05-tool-detail-request.png) Request with date validation and booked ranges | ![Incoming requests](docs/screenshots/06-incoming-requests.png) Owner approves or declines |
| ![Loan page](docs/screenshots/07-loan-activity.png) Loan page with automation activity delivered by n8n | ![Member dashboard](docs/screenshots/08-member-dashboard.png) Member dashboard |
| ![Admin overview](docs/screenshots/09-admin-overview.png) Admin: stats, automation health, audit log | ![Admin listings](docs/screenshots/10-admin-listings.png) Admin: moderate listings |
| ![Admin users](docs/screenshots/11-admin-users.png) Admin: Trusted Lender management | ![My listings](docs/screenshots/03-my-listings.png) Owner's listings |

---

## Architecture

```
 Browser (Next.js client components)
   │  Clerk session JWT (aud: "convex", claims: name, email)
   ▼
 Convex ──────── queries / mutations ──► database (users, tools, loans, …)
   │  every function re-checks identity, ownership and role
   │
   │  transactional outbox ──► scheduled action ──HMAC──► n8n webhook ──► email
   │                                                       (Resend or mock)
   ◄──── HMAC-signed HTTP actions (/n8n/*) ◄──── n8n daily overdue job
                                                  n8n error-handler workflow
```

- **Next.js** renders the UI. `src/proxy.ts` (the Next 16 name for
  middleware) only redirects signed-out visitors away from `/dashboard` and
  `/admin`. It is a convenience, not the security boundary.
- **Convex** is the security boundary. Every public query and mutation finds
  the caller from the Clerk JWT that Convex has verified
  (`convex/lib/auth.ts`). It never trusts a user ID sent by the client.
- **Clerk** handles sign-up and sign-in. On first load, `users.store` creates or
  updates the matching Convex `users` row from the token's `name` and `email`
  claims.
- **n8n** sends email and runs the daily overdue job. Convex never calls an
  email provider directly.

### Data model (`convex/schema.ts`)

| Table | Purpose |
|---|---|
| `users` | Clerk identity, display name, email, `role` (`user`/`admin`), `isTrustedLender` |
| `tools` | Listings. `availabilityStatus`: `available`, `unavailable` (paused) or `removed` (soft-deleted) |
| `loans` | `startDate`/`endDate` (inclusive, `YYYY-MM-DD`, UTC), `status` plus a timestamp per transition |
| `notificationOutbox` | Delivery state machine for each email event |
| `automationActivity` | User-visible history of notifications and reminders for each loan |
| `adminAuditLog` | Who did what, to which record, and when |
| `webhookReceipts` | Request IDs already seen from n8n (replay protection) |
| `workflowErrors` | Failures reported by the n8n error workflow |

Listings are soft-deleted so that loan history stays intact.

---

## Borrowing rules

The loan state machine lives in `convex/lib/domain.ts`. That file is pure
TypeScript, shared by the backend, the frontend and the unit tests.

```
pending ──owner approves──► approved ──owner confirms return──► returned
   │ owner declines ──► declined
   │ borrower cancels ─► cancelled
   └ system declines ──► declined   (when an overlapping request is approved
                                      or the listing is removed)
```

- **The owner confirms the return.** The borrower can only press "I've handed
  it back". That flags the loan but doesn't change its status, so a borrower
  can't close a loan for a tool the owner never got back.
- Dates are inclusive. A loan lasts **at most 30 days** and must start
  **within 180 days**, and it can't start in the past.
- An **approved** loan blocks its dates. New requests that overlap it are
  rejected.
- Several **pending** requests may overlap, so the owner can choose between
  them. Approving one **automatically declines** the overlapping ones, and
  those borrowers are notified.
- A borrower can't request their own tool or send a duplicate pending request
  for the same dates. Paused or removed tools can't be requested.
- A tool can't be deleted while it is lent out. Deleting it declines any
  pending requests.
- **Overdue**: an approved loan whose `endDate` is before today (UTC).

---

## Security and privacy

- **Authorization on the server.** Ownership and the admin role are checked
  inside each Convex function. Hiding a button in the UI is only for
  convenience, and the backend rejects any action the caller isn't allowed to
  take. Admin pages show "Administrators only" to members, but the data is
  protected because every `admin.*` function checks the role.
- **There's no way to make yourself admin.** The first admin is created by
  `users:bootstrapAdmin`, an *internal* mutation that can only be run with
  deployment credentials (see [setup](#6-make-yourself-admin)).
- **Members see minimal personal data.** Members see only other members'
  **first names**. Emails are visible only to admins. The notification outbox
  stores IDs and non-personal fields only, and email addresses are looked up
  when the message is sent.
- **Input is validated twice.** The forms and Convex share the same Zod schemas
  (`convex/lib/validation.ts`), and Convex validates again independently.
- **Rate limits** (`convex/lib/rateLimits.ts`, token buckets per user):
  creating listings (burst 5, then 20/hour), loan requests (burst 5, then
  30/hour), loan actions (burst 20, then 60/minute), and a global cap on the
  n8n endpoints.
- **Server-to-server requests are signed** in both directions with HMAC-SHA256
  over `timestamp.body`. Each direction has its own secret. Requests are
  rejected if the timestamp is more than ±5 minutes off, if the request ID was
  already used, or if the body is over 32 KB or fails the schema. Failures
  return a generic error, and the reason is logged only on the server.
- **Secrets stay out of git.** `.env*` files are git-ignored except the
  `*.example` files. The exported n8n workflow JSON contains no secrets.

---

## Notifications and automation

**Transactional outbox** (`convex/lib/outbox.ts`, `convex/notifications.ts`):
mutations never call external services. In the *same transaction* as the
state change, the mutation inserts an outbox row and an activity row and
schedules a delivery action. If the mutation rolls back, no email goes out. If
it commits, the event is durably recorded even if n8n is down.

- Delivery uses up to **5 attempts with exponential backoff** (30 s, 1 m, 2 m,
  …). After that the event is marked `dead` and shows on the admin dashboard
  with a retry button.
- A two-minute "sending" lease and a **cron every 5 minutes** pick up any
  delivery whose scheduled retry was lost.
- Event IDs are stable (`notify:{eventType}:{loanId}`), so a duplicate delivery
  is a no-op on both sides.

Events: request created (to the owner), approved / declined (to the borrower),
returned (to the borrower), and overdue reminders.

**Overdue reminders**: n8n runs daily at 09:00 UTC. It asks Convex which loans
are due a reminder, sends them, and writes each result back. Reminders go out
on **days 1, 3, 7, 14, 21 and 28 overdue**: at most one per period and six in
total, keyed `overdue-reminder:{loanId}:{period}`.

**Error handling**: an n8n error workflow sends a short summary of any failed
execution to Convex, where it appears on the admin overview.

Email is sent through Resend when `RESEND_API_KEY` is set. Otherwise delivery is
mocked and recorded in the n8n execution log. See [`n8n/README.md`](n8n/README.md)
for the workflows and how to run them.

---

## Local setup

**Requires:** Node.js ≥ 24, Docker (only for n8n), a free Clerk account.

### 1. Install

```bash
npm install
```

### 2. Clerk

1. Create a Clerk application with email + password sign-in.
2. **Configure → Integrations → Convex**: activate it. This adds the
   `aud: "convex"` claim that Convex checks.
3. **Configure → Sessions → Customize session token**: add
   ```json
   { "name": "{{user.full_name}}", "email": "{{user.primary_email_address}}" }
   ```
   Without this, users sync with a placeholder name and no email.
4. Copy `.env.example` to `.env.local` and fill in
   `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`.

### 3. Convex

```bash
npx convex dev            # first run creates a deployment and writes CONVEX_* to .env.local
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
npx convex env set APP_BASE_URL http://localhost:3000
```

Leave `npx convex dev` running. It pushes function changes as you edit. Without
a Convex account it runs a backend on your machine only.

### 4. Run the app

```bash
npm run dev               # http://localhost:3000
```

Optional sample data, flagged `isSample` and removable:

```bash
npx convex run seed:sampleData
npx convex run seed:clearSampleData
```

### 5. n8n (optional, needed for email)

The app works without n8n. Notifications wait in the outbox and show as
failed/retrying on the admin dashboard. To run the automation:

```bash
cp .env.n8n.example .env.n8n          # fill in; generate secrets with: openssl rand -hex 32
docker compose up -d                  # editor at http://localhost:5678 (bound to localhost)
npx convex env set N8N_WEBHOOK_URL http://localhost:5678/webhook/lendloop-notify
npx convex env set N8N_WEBHOOK_SECRET <same as LENDLOOP_WEBHOOK_SECRET>
npx convex env set N8N_INBOUND_SECRET <same as LENDLOOP_INBOUND_SECRET>
```

Then import and publish the workflows as described in
[`n8n/README.md`](n8n/README.md#run-locally).

### 6. Make yourself admin

Sign in once so your user record exists, then run:

```bash
npx convex run users:bootstrapAdmin '{"email":"you@example.com"}'
```

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` / Vercel | Clerk frontend key (public by design) |
| `CLERK_SECRET_KEY` | `.env.local` / Vercel | Clerk server key. Used by `proxy.ts` and E2E sign-in tokens. **Secret** |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | `.env.local` / Vercel | `/sign-in`, `/sign-up` |
| `CONVEX_DEPLOYMENT` | `.env.local` | Written by `npx convex dev`. Selects the dev deployment |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` / Vercel | Convex client URL |
| `NEXT_PUBLIC_CONVEX_SITE_URL` | `.env.local` | Convex HTTP-actions URL (informational) |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex env | Clerk issuer that Convex trusts. Required |
| `APP_BASE_URL` | Convex env | Used to build loan links in emails |
| `N8N_WEBHOOK_URL` | Convex env | Request-notification webhook. Empty means notifications stay queued |
| `N8N_WEBHOOK_SECRET` | Convex env | Signs Convex → n8n requests. **Secret** |
| `N8N_INBOUND_SECRET` | Convex env | Verifies n8n → Convex requests. **Secret**, different from the above |
| `N8N_ENCRYPTION_KEY` | `.env.n8n` | n8n credential encryption. **Secret** |
| `LENDLOOP_WEBHOOK_SECRET`, `LENDLOOP_INBOUND_SECRET` | `.env.n8n` | Same values as the two Convex secrets above |
| `LENDLOOP_CONVEX_SITE_URL` | `.env.n8n` | Where n8n calls Convex (`http://host.docker.internal:3211` locally) |
| `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS` | `.env.n8n` | Real email. Empty key means mock delivery |
| `E2E_USER_A_EMAIL`, `E2E_USER_B_EMAIL`, `E2E_ADMIN_EMAIL`, `E2E_BASE_URL` | `.env.local` | Playwright accounts and target |

No server secret uses the `NEXT_PUBLIC_` prefix. `.env*` files are git-ignored except
the two `*.example` templates.

---

## Testing

| Command | What it covers |
|---|---|
| `npm test` | All Vitest projects (131 tests) |
| `npm run test:unit` | Pure logic: date rules, state machine, reminder periods, HMAC, Zod schemas, and checks that the schema matches the domain constants |
| `npm run test:backend` | Convex functions against `convex-test`: authorization, ownership, the loan lifecycle, overlap and auto-decline, outbox retries, admin actions, and HTTP endpoint signature/replay checks |
| `npm run test:ui` | React Testing Library: public tool browser privacy and filtering, request-form validation and error handling, status badges |
| `npm run test:e2e` | Playwright in a real browser with two users in separate sessions (below) |
| `bash scripts/test-n8n.sh` | 11 live checks against running n8n + Convex: valid/invalid signatures, stale timestamps, replays, bad payloads, duplicate events |
| `npm run typecheck` · `npm run lint` | TypeScript (app and Convex) and ESLint |

### End-to-end tests

`tests/e2e/borrowing-lifecycle.spec.ts` drives the full flow in two isolated
browser sessions. User A lists a tool and User B requests it. A approves, and
B's page switches to "Active loan" live. B hands the tool back, A confirms, and
both see "Returned". A second test checks owner-only and borrower-only actions.
`admin-moderation.spec.ts` lists a tool as User A. It checks that an anonymous
visitor sees it with no owner details (no names or email addresses anywhere on
the page). An admin then removes it with a reason, and the test confirms it
disappears for the public and the owner and shows up in the audit log.
`access-control.spec.ts` checks that signed-out visitors are redirected, that
members are refused `/admin`, and that the admin can open every admin page.
The signed-out checks also run at a mobile (Pixel 7) screen size.

Setup: create two member accounts and one admin in Clerk, and put their emails
in `.env.local` as `E2E_USER_A_EMAIL`, `E2E_USER_B_EMAIL` and
`E2E_ADMIN_EMAIL`. The tests sign in through `@clerk/testing` using sign-in
tokens minted with `CLERK_SECRET_KEY`. Password sign-in can't be automated
while Clerk's new-device verification (Client Trust) is on, because each new
browser is asked for an emailed code.

Notes:
- The suite reuses a running dev server or starts one. Set `E2E_BASE_URL` to
  test a deployed site.
- Each run creates three listings and deletes or removes them afterwards. Listings left by
  an interrupted run are deleted at the start of the next run.
- Listing creation is rate-limited, so more than one or two runs back to back will
  pause on User A's limit. The test then fails with a message saying so; wait
  a few minutes and rerun.

---

## Project structure

```
convex/                 Backend: schema, queries, mutations, HTTP actions, crons
  lib/domain.ts         Pure business rules (shared with frontend and tests)
  lib/auth.ts           Identity, ownership and admin checks
  lib/validation.ts     Zod schemas shared with the forms
  lib/outbox.ts         Transactional outbox
  lib/hmac.ts           HMAC signing and verification
  lib/rateLimits.ts     Per-user rate limits
  tools.ts loans.ts     Member features
  admin.ts              Admin features (role-checked) + audit log
  notifications.ts      Outbox delivery, retries, re-drive
  automation.ts http.ts Endpoints called by n8n
src/app/                Next.js routes: public site, /dashboard, /admin, auth pages
src/components/         UI (shadcn/ui primitives in components/ui)
src/proxy.ts            Redirects signed-out visitors away from protected routes
n8n/                    Workflow source (src/), generated JSON (workflows/), docs
tests/unit|integration|e2e
scripts/test-n8n.sh     Live n8n security checks
docker-compose.yml      Local n8n
```

---

## Design decisions and trade-offs

- **Convex as the only backend.** Queries are reactive, so both sides of a loan
  see changes instantly with no polling or socket code. Mutations are
  transactions, which makes the outbox pattern simple to get right.
- **Authorization in every function, not in middleware.** Middleware can't
  express "only this tool's owner", and the backend has to be safe even if
  someone calls it directly with a valid token.
- **The owner confirms returns.** This protects lenders. The borrower's
  "handed back" flag stops a careless owner from leaving a loan open
  indefinitely without anyone noticing.
- **Overlapping pending requests are allowed.** Owners get a choice, and
  approving one auto-declines the rest so nothing is double-booked.
- **Email goes through n8n behind an outbox.** Email delivery is slow and can
  fail. Keeping it outside the database transaction and retrying with backoff
  means a provider outage delays an email but never loses it or blocks a
  member's action.
- **UTC calendar dates.** Loans are whole days stored as `YYYY-MM-DD`, which
  avoids time-zone drift in overlap checks. The trade-off is that "today" flips
  at midnight UTC, not local midnight.
- **Soft delete for listings** keeps loan history and audit records intact.

---

## Deployment

### Live demo

**https://lendloop-swart.vercel.app**

| Piece | Where it runs |
| --- | --- |
| Next.js app | Vercel, built with `npx convex deploy --cmd 'npm run build'` |
| Data and server functions | Convex production deployment |
| Authentication | Clerk **development** instance (no custom domain) |
| n8n workflows | Render free tier, from [`render.yaml`](render.yaml) and [`n8n/render/`](n8n/render/) |

**Try it:** sign up with any email address. Open a second account in a
private window to play both sides: list a tool as one user, request it as
the other, then approve, hand back and confirm the return. Each loan page
shows the automation activity that n8n wrote back. Admin features are
not open to sign-ups. They are shown in the [screenshots](#screenshots),
and I can grant admin access to a reviewer on request.

**What to expect:**

- **Clerk development instance.** You'll see a development banner on
  sign-in, and Clerk's dev usage limits apply. A production instance
  needs a custom domain (see step 2 below).
- **n8n cold starts.** Render's free tier sleeps idle services. The
  keep-alive cron in [`convex/keepalive.ts`](convex/keepalive.ts) (on when
  `N8N_KEEPALIVE=true`) pings n8n's `/healthz` every 10 minutes to keep it awake. If n8n is still
  asleep, the first notification can take a minute. Nothing is lost:
  events wait in the Convex outbox and are retried.
- **No persistent n8n storage.** The free tier has no disk, so the image
  imports and publishes the workflows on every boot, and n8n's execution
  history resets when it restarts.
- **Email.** Email is sent through Resend when `RESEND_API_KEY` is set on
  the n8n service. Without it, delivery is mocked and logged. Either way
  the result is written back and shown on the loan page.
- The n8n editor URL isn't published here on purpose.

### Deploying your own copy

The production setup the demo stops short of (a Clerk production instance
on your own domain, and paid hosting for n8n) looks like this:

1. **Convex.** Run `npx convex login`. Create a production deployment and set its env:
   `npx convex env set --prod CLERK_JWT_ISSUER_DOMAIN https://clerk.<your-domain>`, plus
   `APP_BASE_URL`, `N8N_WEBHOOK_URL`, `N8N_WEBHOOK_SECRET` and `N8N_INBOUND_SECRET` (new values, not the dev ones).
   Generate a **production deploy key** in the Convex dashboard.
2. **Clerk.** Create a production instance on your domain (DNS verification is a
   manual step). Enable the Convex integration and repeat the session-token claims
   from step 2 of Local setup.
3. **Vercel.** Import the repo. Set `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`,
   `CLERK_SECRET_KEY` (production keys), `CONVEX_DEPLOY_KEY`, and the
   sign-in/up URLs. Set the build command to
   `npx convex deploy --cmd 'npm run build'`, which deploys Convex functions and
   sets `NEXT_PUBLIC_CONVEX_URL` for the build.
4. **n8n.** Use n8n Cloud, or self-host behind HTTPS with persistent storage and the
   editor protected by the owner account (plus SSO or an IP allow-list). Set the
   variables from `.env.n8n.example` with `LENDLOOP_CONVEX_SITE_URL=https://<deployment>.convex.site`,
   import `n8n/workflows/*.json`, and publish them. Point Convex `N8N_WEBHOOK_URL`
   at `https://<n8n-host>/webhook/lendloop-notify`.
5. **Email.** Verify a sending domain in Resend and set `RESEND_API_KEY` and
   `EMAIL_FROM_ADDRESS` in n8n.
6. **Admin and smoke test.** Sign in, then run `npx convex run --prod users:bootstrapAdmin '{"email":"…"}'`.
   Then run `E2E_BASE_URL=https://<app> npm run test:e2e` with dedicated test accounts.

If n8n is down, the app keeps working. Notifications queue in the outbox and
are re-driven automatically.

---

## Further documentation

- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): components, data model, state machine, outbox
- [`docs/SECURITY.md`](docs/SECURITY.md): threat model, RBAC matrix, signing format, secrets
- [`docs/API.md`](docs/API.md): Convex functions, HTTP endpoints, webhook contract
- [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md): what should change before scaling
- [`n8n/README.md`](n8n/README.md): workflows, reminder policy, email delivery

---

## Known limitations

- **The live demo is not a production deployment.** It uses a Clerk
  development instance and free-tier n8n on Render, which has cold starts and
  no persistent storage. See [Live demo](#live-demo).
- **Admin roles are managed from the terminal.** There's no UI to promote
  another admin. The schema and audit log already include a `set_role` action,
  ready for it.
- **No photos, search or map** for listings. Browsing is by category.
- **No in-app messaging**: members can't arrange the hand-over inside LendLoop.
- **Email only.** There are no in-app or push notifications, apart from the
  activity feed on each loan.
- Clerk development instances have usage limits and show a development banner.
