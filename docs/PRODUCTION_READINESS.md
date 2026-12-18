# Production readiness

LendLoop is built to take-home scale: a single region, one n8n instance, and tens of users. This note covers what should change before running it for real neighborhoods at larger scale. Each section says what exists **today** and what is **recommended**. Items under "recommended" are not implemented.

## 1. Monitoring and observability (Sentry or Datadog)
**Today:** The Convex dashboard shows function logs and errors. n8n keeps 7 days of execution history. `/api/health` reports only that the web tier is up.
**Recommended:** Add Sentry to Next.js (client and server) and to Convex actions, with release tagging from Vercel. Export Convex logs through a log stream to Datadog. Add synthetic checks for `/`, `/api/health` and the n8n webhook. Track SLOs for request-to-email latency and the share of outbox rows delivered on the first attempt.

## 2. Centralized structured logging
**Today:** `console.*` with short, secret-free messages. Rejection reasons, such as `bad_signature`, are logged server-side only.
**Recommended:** Log JSON with stable fields (`eventId`, `loanId`, `requestId`, `workflow`, `attempt`, `outcome`) and ship it to one sink (Convex log streams and n8n log streaming). Use the event ID as a correlation ID so a single notification can be traced from mutation → outbox → n8n → provider → write-back. Keep the current rule: no emails, tokens or full payloads in logs.

## 3. Alerting for failed automation
**Today:** Failed and `dead` notifications, plus n8n workflow errors (through the Error Trigger workflow), appear on the admin dashboard with a manual Retry. Nobody is paged.
**Recommended:** Alert when any row is `dead`, when the failed count exceeds N in 15 minutes, when the oldest `pending` row is older than 10 minutes, when no overdue run happened in the last 26 hours (dead-man switch), and on n8n error-workflow calls. Route alerts to an on-call channel.

## 4. Database backup and recovery
**Today:** Relies on Convex's managed durability. No scheduled exports.
**Recommended:** Enable Convex scheduled backups (daily, with retention), and test a restore into a staging deployment every quarter. Back up the n8n database or volume (workflows and execution history), and keep workflow JSON in git as the source of truth, which is already the case.

## 5. Rate limiting and abuse prevention
**Today:** Per-user token buckets on listing creation (20/hr), loan requests (30/hr) and loan actions (60/min). A global fixed window on n8n endpoints (600/min). A 32 KB body cap. Bounded queries.
**Recommended:** Add Clerk bot protection and email verification at sign-up. Add per-IP limits at the edge (Vercel Firewall or WAF). Cap active listings and pending requests per user. Add report-a-listing moderation. Rate-limit n8n inbound per workflow rather than globally.

## 6. Stronger webhook replay protection
**Today:** HMAC-SHA256 with a timestamp (±5 min). One-time `requestId` nonces stored for 24h on the Convex side. The `eventId` dedupe on the n8n side lives in workflow static data, so it is lost if the workflow is re-imported.
**Recommended:** Move n8n's dedupe store to Redis or Postgres with a TTL. Bind the nonce into the signed message explicitly, not only into the signed body. Add key IDs (`X-LendLoop-Key-Id`) so receivers can accept two keys during rotation. Restrict n8n's webhook path by IP or mTLS where the host allows it.

## 7. Secret rotation
**Today:** Secrets are set by hand (`npx convex env set`, `.env.n8n`). Rotation requires a coordinated change and causes a short window of rejected (and later retried) requests.
**Recommended:** Store secrets in a manager (Doppler, 1Password or Vault) and sync them to Vercel, Convex and n8n. Support dual-key verification using the key IDs above, rotate every 90 days, and rotate immediately after staff changes. Rotate Clerk keys and the Resend key on the same schedule.

## 8. Email deliverability
**Today:** Resend when `RESEND_API_KEY` is set, otherwise a mock provider. Plain transactional templates. No bounce handling.
**Recommended:** Use a verified sending domain with SPF, DKIM and DMARC. Use a subdomain for transactional mail. Process bounce and complaint webhooks to suppress bad addresses. Add notification preferences and an unsubscribe for reminders. Monitor delivery and open rates.

## 9. Data retention and deletion
**Today:** Listings are soft-deleted. Webhook receipts are pruned after 24h. n8n execution data is pruned after 7 days. Loans, the outbox and the audit log are kept forever. There is no account-deletion flow: deleting a Clerk user leaves the Convex row in place.
**Recommended:** Handle Clerk `user.deleted` webhooks (Svix-verified) to anonymize the Convex user while keeping loan history pseudonymous. Purge delivered outbox payloads after 90 days. Define retention for loans and workflow errors. Publish a privacy policy, and support data export requests (GDPR, Ghana's Data Protection Act).

## 10. Load testing
**Today:** None. Admin counts are capped at 5,000 rows per category, and list pages paginate.
**Recommended:** Use k6 or Artillery against a staging deployment, covering browse, request and approve under concurrent users, and a reminder run with thousands of overdue loans. The latter would need the overdue query paginated (it currently takes up to 500 per run) and n8n batching. Replace the capped counts with maintained aggregate counters (for example the Convex Aggregate component).

## 11. Availability and disaster recovery
**Today:** The app degrades gracefully when n8n or the email provider is down: actions succeed and notifications queue and re-drive. A single n8n container is a single point of failure for email.
**Recommended:** Run n8n in queue mode (main plus workers, Postgres and Redis) or use n8n Cloud. Document RTO and RPO targets. Write a runbook to recreate n8n from git plus secrets. Keep a staging environment that mirrors production.

## 12. Accessibility testing
**Today:** Built with semantic HTML and Radix/shadcn primitives (focus management and ARIA). Visible labels on all form fields. Colors were checked for contrast during design. No automated accessibility tests and no screen-reader audit.
**Recommended:** Add `@axe-core/playwright` checks to the E2E suite and run them in CI. Do a manual keyboard-only pass and a VoiceOver/NVDA pass on the borrowing flow. Run Lighthouse accessibility budgets in CI.

## 13. Operational ownership of n8n
**Today:** Workflows are generated from reviewed JavaScript in `n8n/src`, exported to git, and imported by CLI. One owner account.
**Recommended:** Name an owning team and on-call. Treat git as the source of truth with CI that rebuilds and diffs the JSON, and forbid editor-only changes in production. Pin and upgrade the n8n version on a schedule. Use SSO and role-based editor access, and keep separate staging and production instances.

## 14. Stronger audit and admin controls
**Today:** Every admin mutation writes an append-only audit row (who, what, target, summary, when) in the same transaction. Admin roles are granted from the CLI (`users:bootstrapAdmin`).
**Recommended:** Require MFA for admins (Clerk). Add an audited UI to grant and revoke roles, with two-person approval for promotions. Export the audit log to write-once storage. Add an audit view filtered by actor and target. Make admin sessions time-limited, and alert on unusual admin activity such as bulk removals.

## CI/CD (not in the list, but needed)
**Today:** Lint, typecheck, unit/backend tests and the build run locally. There is no CI pipeline.
**Recommended:** In GitHub Actions, run lint, typecheck, Vitest and the build on every PR. Run Playwright against a preview deployment with dedicated Clerk test users. Run `npx convex deploy` only from `main`.
