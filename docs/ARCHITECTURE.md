# Architecture

## Overview

```
                    ┌──────────────────────────────┐
   Browser          │  Next.js 16 (App Router)     │
   (member/admin) ─▶│  - public landing page       │
                    │  - /dashboard, /admin (UI)   │
                    │  - proxy.ts: signed-out      │
                    │    redirect only             │
                    └──────┬───────────────┬───────┘
                           │ Clerk session │ Convex client (WebSocket)
                           ▼               ▼  + Clerk JWT (aud "convex")
                    ┌────────────┐   ┌──────────────────────────────────┐
                    │   Clerk    │   │ Convex                           │
                    │ identity,  │◀──│ - queries / mutations (all authz)│
                    │ sign-in UI │JWKS - schema + indexes              │
                    └────────────┘   │ - notificationOutbox + scheduler │
                                     │ - crons (re-drive, prune)        │
                                     │ - HTTP actions /n8n/*            │
                                     └──────┬───────────────▲───────────┘
                     signed POST (secret A) │               │ signed POST (secret B)
                                            ▼               │
                                     ┌──────────────────────┴──────────┐
                                     │ n8n (Docker)                     │
                                     │ 1 Request notification (webhook) │
                                     │ 2 Overdue reminders (daily cron) │
                                     │ 3 Error handler (Error Trigger)  │
                                     └──────┬───────────────────────────┘
                                            ▼
                                     Resend (or mock provider)
```

## Responsibilities

| Layer | Owns | Deliberately does not own |
|---|---|---|
| Next.js | Rendering, routing, forms, client-side validation (same Zod schemas as the server) | Any authorization decision. `proxy.ts` only redirects signed-out users for UX |
| Clerk | Sign-up/sign-in, sessions, JWT issuance | Roles. The `role` field lives in Convex so it can't be changed from the client |
| Convex | Data, business rules, authorization, audit log, outbox, scheduling, n8n endpoints | Sending email |
| n8n | Email composition and delivery, daily reminder schedule, error reporting | Deciding who is overdue or which reminders are due (Convex answers that) |

## Identity flow

1. Clerk signs the user in and issues a JWT from the `convex` template (`aud: "convex"`) with `name` and `email` claims.
2. `ConvexProviderWithClerk` attaches the token to every Convex call.
3. `convex/auth.config.ts` trusts only the issuer in `CLERK_JWT_ISSUER_DOMAIN`.
4. After sign-in, `<UserSync>` calls `users.store`. It upserts the `users` row from the verified identity (no arguments, so the client can't choose its own role or ID). New users are always `role: "user"`.
5. Every function resolves the caller with `requireAuthenticatedUser(ctx)` (lookup `by_clerkId` = `identity.subject`).

## Data model

| Table | Purpose | Key indexes |
|---|---|---|
| `users` | Profile, `role` (user/admin), `isTrustedLender` | `by_clerkId`, `by_email`, `by_role` |
| `tools` | Listings; `availabilityStatus` available/unavailable/removed (soft delete) | `by_owner`, `by_status`, `by_status_category` |
| `loans` | Requests and loans; `status` pending/approved/declined/cancelled/returned | `by_tool_status`, `by_borrower`, `by_owner`, `by_status_endDate` |
| `notificationOutbox` | One row per outbound notification; status pending/sending/delivered/failed/dead | `by_eventId`, `by_status_nextAttempt`, `by_loan` |
| `automationActivity` | Per-loan automation timeline shown on the loan page | `by_idempotencyKey`, `by_loan` |
| `adminAuditLog` | Every admin mutation | `by_createdAt` |
| `webhookReceipts` | Seen `requestId`s for replay protection (24h TTL) | `by_requestId`, `by_receivedAt` |
| `workflowErrors` | Sanitized n8n failures | `by_receivedAt` |

All queries use indexes and bounded `take()`/pagination. There are no full table scans on user-facing paths.

## Loan state machine

```
            approve (owner)            confirmReturn (owner)
 pending ───────────────────▶ approved ──────────────────────▶ returned
   │  │                          │
   │  └─ decline (owner/system)  └─ markHandedBack (borrower) sets returnRequestedAt only
   └──── cancel (borrower) ──▶ cancelled
         ──▶ declined
```

Transitions are defined once in `convex/lib/domain.ts` (`canTransition`) and enforced in every mutation. Approving re-checks date overlap against approved loans inside the same transaction, and auto-declines overlapping pending requests.

## Notification pipeline (transactional outbox)

1. A loan mutation calls `enqueueLoanNotification`, which inserts an outbox row and an activity row **in the same transaction** as the state change, then schedules `notifications.deliver`. The event ID is `notify:{eventType}:{loanId}`, so a second enqueue is a no-op.
2. `deliver` (an action) claims the row with a 2-minute lease, signs the canonical JSON and POSTs it to n8n with a 10s timeout.
3. Success needs HTTP 2xx **and** `{status:"sent"}` from n8n. Otherwise the row goes to `failed` with backoff `30s·2^(n-1)`. After 5 attempts it is `dead` and appears in the admin dashboard with a Retry button.
4. A cron re-drives due `failed` rows and expired `sending` leases every 5 minutes, so a crash between steps can't strand a notification.

## Overdue reminders

The n8n daily cron asks Convex `POST /n8n/overdue-loans`. Convex returns only loans with a due reminder period (1, 3, 7, 14, 21, 28 days overdue) whose key `overdue-reminder:{loanId}:{period}` is not yet `sent`. n8n emails each borrower and writes the result back with `POST /n8n/reminder-result`.

## Real-time behavior

Convex queries are reactive. When an owner approves, the borrower's open loan page updates without polling. The E2E suite relies on this.

## Deployment topology (target)

| Component | Target | Notes |
|---|---|---|
| Web | Vercel | `npx convex deploy --cmd 'npm run build'` in the build step |
| Backend | Convex cloud (production deployment) | Env vars set with `npx convex env set --prod` |
| Auth | Clerk production instance | Needs a custom domain |
| Automation | n8n Cloud or a self-hosted n8n behind TLS with an owner account | Never exposed without authentication |
| Email | Resend | Optional. Mock provider otherwise |

See the README for setup and `docs/PRODUCTION_READINESS.md` for what is not done yet.
