# Security

## Threat model (summary)

| Threat | Mitigation |
|---|---|
| A member edits or deletes someone else's listing or loan | Ownership is checked in every Convex mutation (`requireToolOwner`, `requireLoanParticipant`). The UI hiding a button is never the control |
| A member calls admin functions directly | `requireAdmin` reads `role` from the database row, not from the client or token |
| A user escalates their own role | `users.store` takes no arguments and always creates `role: "user"`. Roles change only through `internal` functions, which can't be called from a client |
| Public visitors harvest member data | `tools.listPublic` returns only `{name, category}`. Signed-in members see the lender's **first name** and Trusted badge only, never an email |
| Forged or replayed webhooks | HMAC-SHA256 both ways, a ±5 min timestamp window, a one-time `requestId` nonce, and separate secrets per direction |
| Duplicate emails | Event IDs and idempotency keys, checked by Convex and again by n8n |
| Secret leakage | Secrets live only in git-ignored env files and server-side env. No `NEXT_PUBLIC_` secrets. Workflow exports are generated with a secret-pattern guard |
| Abuse and spam | Per-user rate limits on create, request and loan actions; a global rate limit on n8n endpoints; a 32 KB body cap |
| Stored XSS | React escapes output. `sanitizeText` strips control characters. Lengths are bounded by Zod and Convex validators |

## Authentication

- Clerk issues the session. Convex verifies the JWT against the Clerk issuer (`convex/auth.config.ts`, `applicationID: "convex"`).
- `src/proxy.ts` redirects signed-out visitors away from `/dashboard` and `/admin`. This is a **convenience only**. Each backend function authorizes independently.

## Authorization (RBAC)

| Capability | user | owner of resource | admin |
|---|---|---|---|
| Browse tools (names, categories, first names) | ✓ | ✓ | ✓ |
| Create a listing | ✓ | | ✓ |
| Edit or remove a listing | | ✓ (not while lent out) | ✓ remove, with a reason (audited) |
| Request a loan | ✓ (not own tool) | | ✓ |
| Approve, decline or confirm a return | | ✓ tool owner | |
| Cancel a request or mark handed back | | ✓ borrower | |
| View a loan | | ✓ either participant | ✓ |
| Set Trusted Lender, retry notifications, resolve errors | | | ✓ (audited) |

Non-participants get `NOT_FOUND` rather than `FORBIDDEN` for loans, so IDs can't be probed. The backend tests include a negative test for every rule above (`tests/integration/*.test.ts`). Disabling the owner check makes them fail.

## Webhook signing

Same scheme in both directions, implemented in `convex/lib/hmac.ts` and `n8n/src/shared.js`.

```
body      = canonicalJson(payload)          # keys sorted recursively, no whitespace
message   = `${timestamp}.${body}`           # timestamp = Unix seconds
signature = hex(HMAC_SHA256(secret, message))

X-LendLoop-Timestamp: 1767000000
X-LendLoop-Signature: sha256=<64 hex chars>
```

The receiver:

1. Rejects requests with missing headers, or with a timestamp more than 300 s from its clock.
2. Recomputes the HMAC over the **raw** body and compares in constant time.
3. Rejects a reused nonce: `requestId` for Convex endpoints, `eventId` for n8n.
4. Validates the payload with Zod.

| Direction | Secret (Convex name / n8n name) |
|---|---|
| Convex → n8n (notifications) | `N8N_WEBHOOK_SECRET` / `LENDLOOP_WEBHOOK_SECRET` |
| n8n → Convex (`/n8n/*`) | `N8N_INBOUND_SECRET` / `LENDLOOP_INBOUND_SECRET` |

Failures return a generic `401 {"error":"unauthorized"}`. The specific reason is logged server-side only. Generate each secret with `openssl rand -hex 32`.

## Idempotency

- Notifications use event ID `notify:{eventType}:{loanId}`, unique in the outbox. n8n also remembers delivered event IDs and answers duplicates with `{status:"sent", duplicate:true}` without sending again.
- Reminders use key `overdue-reminder:{loanId}:{period}`. Convex only accepts keys it would itself compute, so a forged key gets 422. The write-back is idempotent, and n8n also skips keys it already delivered.
- Admin retry re-queues the **same** event ID, so the receiver still deduplicates.

## Data minimization

- The notification payload carries only the tool name, dates, the loan URL, and the recipient's first name and email.
- Workflow error reports pass through `sanitizeError`: URLs are replaced with `[url]`, long hex runs (tokens) with `[redacted]`, and the text is truncated to 200 characters.
- n8n execution logs mask email addresses (`d***@example.com`).
- `users.me` never returns `clerkId`. The client-side `errorMessage()` only shows `ConvexError` messages, never raw stack traces.

## Secrets management

| Secret | Where it lives | Never |
|---|---|---|
| `CLERK_SECRET_KEY` | `.env.local`, Vercel env | in `NEXT_PUBLIC_*`, the repo, or screenshots |
| `CLERK_JWT_ISSUER_DOMAIN`, `N8N_*` | Convex env (`npx convex env set`) | in the browser bundle |
| `N8N_ENCRYPTION_KEY`, `LENDLOOP_*`, `RESEND_API_KEY` | `.env.n8n` (git-ignored, mode 600) | in `docker-compose.yml` or workflow JSON |

`.gitignore` excludes `.env*` except the two `*.example` files, which contain placeholders only.

## Audit log

Every admin mutation (`remove_listing`, `set_trusted_lender`, `retry_notification`) writes `adminAuditLog` with the actor, target, a summary and a timestamp in the same transaction. The audit log is append-only: no function updates or deletes it.

## n8n hardening

- The editor is bound to `127.0.0.1` and requires the owner account.
- `$env` access is enabled only so Code nodes can read the signing secrets. Only `crypto` is allowed as a built-in module.
- Execution data is pruned after 7 days.
- In production, put n8n behind TLS, restrict the editor (SSO or IP allow-list), and expose only the `/webhook/lendloop-notify` path.

## Reporting

This is a take-home project. Report issues privately to the repository owner.
