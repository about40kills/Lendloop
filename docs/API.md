# API

LendLoop has three API surfaces:

1. **Convex functions**, called by the web app through the Convex client with a Clerk JWT.
2. **Convex HTTP endpoints**, called by n8n and signed with HMAC.
3. **The n8n webhook**, called by Convex and signed with HMAC.

Errors from Convex functions are `ConvexError` with `data = {code, message}`, where `code` is one of
`UNAUTHENTICATED | FORBIDDEN | NOT_FOUND | INVALID_INPUT | CONFLICT | RATE_LIMITED`.

## 1. Convex functions (public)

All of these except `tools.listPublic` require a signed-in user. "Owner" means the owner of the tool.

### users
| Function | Type | Who | Notes |
|---|---|---|---|
| `users.store` | mutation | signed in | No args. Upserts the caller from the JWT and returns the user ID |
| `users.me` | query | signed in | `{_id, name, email, role, isTrustedLender}` or `null` |

### tools
| Function | Type | Who | Args → result |
|---|---|---|---|
| `tools.listPublic` | query | anyone | `{category?}` → `[{name, category}]` (max 24, available only) |
| `tools.browse` | query | signed in | `{category?}` → tools with `lenderFirstName`, `isTrustedLender`, `isOwn` |
| `tools.get` | query | signed in | `{toolId}` → tool, `bookedRanges`, `myPendingRequests`. Non-owners see available tools only |
| `tools.myListings` | query | signed in | → own tools with pending and active counts |
| `tools.create` | mutation | signed in, rate-limited | `{name, description, category, condition}` → `toolId` |
| `tools.update` | mutation | owner | `{toolId, name, description, category, condition, availabilityStatus: "available" \| "unavailable"}` |
| `tools.remove` | mutation | owner | `{toolId}`. Blocked while a loan is approved. Auto-declines pending requests |

### loans
| Function | Type | Who | Notes |
|---|---|---|---|
| `loans.request` | mutation | non-owner, rate-limited | `{toolId, startDate, endDate}` (YYYY-MM-DD, ≤30 days, ≤180 days ahead, no overlap with approved loans) |
| `loans.approve` | mutation | owner | `{loanId}` → `{autoDeclined}`. Re-checks dates and overlap |
| `loans.decline` | mutation | owner | `{loanId}` |
| `loans.cancel` | mutation | borrower | `{loanId}` (pending only) |
| `loans.markHandedBack` | mutation | borrower | `{loanId}`. Sets `returnRequestedAt` |
| `loans.confirmReturn` | mutation | owner | `{loanId}` → `returned` |
| `loans.myRequests` | query | signed in | Loans where the caller is the borrower |
| `loans.incoming` | query | signed in | Loans on the caller's tools |
| `loans.get` | query | participant or admin | Loan, counterpart first name, automation activity |
| `loans.dashboardSummary` | query | signed in | `{today}` → counts for the dashboard |

### admin (all require `role: "admin"`)
| Function | Type | Notes |
|---|---|---|
| `admin.stats` | query | `{today}` → totals, including overdue count (counts capped at 5000, flagged `capped`) |
| `admin.listTools` / `listLoans` / `listUsers` | query | Paginated (`paginationOpts`) |
| `admin.recentAuditLog` | query | Latest audit entries |
| `admin.automationHealth` | query | Outbox counts by status, failed/dead events, recent workflow errors |
| `admin.removeListing` | mutation | `{toolId, reason}` (reason ≥ 3 chars). Audited |
| `admin.setTrustedLender` | mutation | `{userId, trusted}`. Audited |
| `admin.retryNotification` | mutation | `{outboxId}` for a failed or dead row. Audited |
| `admin.markWorkflowErrorResolved` | mutation | `{errorId}` |

Internal-only functions (not callable from clients): `users.bootstrapAdmin`, `notifications.*`, `automation.*`, `seed.*`.

## 2. Convex HTTP endpoints (n8n → Convex)

Base URL: `https://<deployment>.convex.site` (local `http://127.0.0.1:3211`).

All endpoints use `POST` with `Content-Type: application/json` and headers `X-LendLoop-Timestamp` and `X-LendLoop-Signature` (see `SECURITY.md`), signed with `N8N_INBOUND_SECRET`. Every body must include a unique `requestId` matching `^[A-Za-z0-9:_-]{8,100}$`.

Common responses:

| Status | Body | Cause |
|---|---|---|
| 401 | `{"error":"unauthorized"}` | Missing, expired or invalid signature |
| 409 | `{"error":"replayed_request"}` | `requestId` already seen |
| 400 | `{"error":"invalid_json" \| "missing_request_id" \| "invalid_payload", fields?}` | Bad input |
| 413 | `{"error":"too_large"}` | Body > 32 KB |
| 429 | `{"error":"rate_limited"}` | > 600 requests/min |
| 503 | `{"error":"not_configured"}` | Inbound secret not set |

### `POST /n8n/overdue-loans`
Request: `{"requestId": "..."}`
```json
{ "generatedAt": "2026-12-18T09:00:00.000Z", "count": 1,
  "loans": [{ "loanId": "...", "period": 1, "idempotencyKey": "overdue-reminder:<loanId>:1",
              "daysOverdue": 3, "endDate": "2026-12-15", "toolName": "Cordless drill",
              "borrower": { "firstName": "Jonas", "email": "..." } }] }
```

### `POST /n8n/reminder-result`
```json
{ "requestId": "...", "loanId": "...", "period": 1,
  "idempotencyKey": "overdue-reminder:<loanId>:1",
  "status": "sent", "provider": "resend", "errorMessage": "optional" }
```
`200 {"recorded": true, "duplicate": false}`. A repeat returns `duplicate: true`. A key that doesn't match the loan and period returns `422`.

### `POST /n8n/workflow-error`
```json
{ "requestId": "...", "workflowName": "LendLoop · Overdue reminders",
  "executionId": "42", "errorSummary": "short, sanitized", "failedAt": "ISO-8601" }
```
`200 {"recorded": true}`.

## 3. n8n webhook (Convex → n8n)

`POST {N8N_WEBHOOK_URL}` (for example `https://n8n.example.com/webhook/lendloop-notify`), signed with `N8N_WEBHOOK_SECRET`, with header `Idempotency-Key: <eventId>`.

```json
{ "eventId": "notify:borrow_request_approved:<loanId>",
  "eventType": "borrow_request_created | borrow_request_approved | borrow_request_declined | loan_returned",
  "occurredAt": "ISO-8601", "attempt": 1,
  "loan": { "id": "...", "toolName": "...", "startDate": "YYYY-MM-DD", "endDate": "YYYY-MM-DD",
            "url": "https://app/dashboard/loans/<id>" },
  "recipient": { "firstName": "Maya", "email": "..." } }
```

| Response | Meaning to Convex |
|---|---|
| `200 {"status":"sent","provider":"resend\|mock","duplicate":false}` | Delivered |
| `200 {"status":"sent","duplicate":true}` | Already delivered earlier. Treated as delivered |
| `200 {"status":"failed", ...}` or non-2xx | Retry with backoff |
| `401` / `400` | Bad signature or invalid payload. Treated like any failure: retried with backoff until `dead`, so a misconfigured secret shows up in the admin dashboard |

## Health check

`GET /api/health` (Next.js) → `200 {"status":"ok","service":"lendloop-web"}`.
