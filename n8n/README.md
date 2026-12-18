# LendLoop automation (n8n)

Three workflows, generated from reviewable JavaScript in `src/` by
`node n8n/build-workflows.mjs`, which writes `workflows/*.json`. **The exported
JSON contains no secrets.** Every secret is read from the container
environment (`$env`), which comes from the git-ignored `.env.n8n` file.

| Workflow | File | Trigger | What it does |
|---|---|---|---|
| Request notification | `workflows/request-notification.json` | Webhook `POST /webhook/lendloop-notify` | Verifies HMAC and timestamp, validates the payload, skips duplicate `eventId`s, sends the email (Resend or mock), and returns `{status, provider}` to Convex |
| Overdue reminders | `workflows/overdue-reminders.json` | Daily 09:00 (UTC), or manual | Signed POST to Convex `/n8n/overdue-loans`, then one reminder per due loan, then a signed write-back to `/n8n/reminder-result` |
| Error handler | `workflows/error-handler.json` | Error Trigger (set as the error workflow of both workflows above) | Sends a sanitised summary (workflow name, execution ID, short message) to Convex `/n8n/workflow-error`, where it appears in the admin dashboard |

`test/simulated-failure.json` is a test fixture: a webhook that throws on
purpose, so you can see the error handler working end to end.

## Run locally

```bash
cp .env.n8n.example .env.n8n            # then fill in the values (see below)
docker compose up -d                    # n8n on http://localhost:5678 (localhost only)
docker compose exec n8n sh -c 'for f in /workflows/*.json; do n8n import:workflow --input=$f; done'
docker compose exec n8n sh -c 'for id in LendLoopErrors01 LendLoopNotify01 LendLoopOverdue1; do n8n publish:workflow --id=$id; done'
docker compose restart n8n
```

Open http://localhost:5678 and create the owner account. The editor is only
bound to `127.0.0.1`.

Secrets must match on both sides:

```bash
# .env.n8n                         # Convex (npx convex env set …)
LENDLOOP_WEBHOOK_SECRET=<A>        N8N_WEBHOOK_SECRET=<A>
LENDLOOP_INBOUND_SECRET=<B>        N8N_INBOUND_SECRET=<B>
                                   N8N_WEBHOOK_URL=http://localhost:5678/webhook/lendloop-notify
```

Generate each secret with `openssl rand -hex 32`. Use different values for A and B.

Stop n8n with `docker compose down`; data persists in the `n8n_data` volume.
Only `docker compose down -v` deletes it.

## Testing

```bash
bash scripts/test-n8n.sh                # 11 live checks: signatures, replay, schema, duplicates
docker compose exec -e N8N_RUNNERS_BROKER_PORT=5680 n8n \
  n8n execute --id=LendLoopOverdue1     # run the reminder workflow now
curl -X POST http://localhost:5678/webhook/lendloop-simulate-failure   # fixture (import it first)
```

## Reminder policy

A loan is overdue once its `endDate` is before today (UTC) and the owner has
not yet confirmed the return. Reminders go out at **1, 3, 7, 14, 21 and 28
days overdue**: at most one per period and at most six in total. The workflow
runs daily, but a borrower is not emailed every day.

The idempotency key is `overdue-reminder:{loanId}:{period}`. Duplicates are
prevented in three places:

1. Convex only returns loans whose current-period key is not already `sent`.
2. The write-back is idempotent on the key, and Convex rejects keys it did not issue.
3. n8n remembers keys it has already delivered, so a lost write-back cannot
   cause a second email on the next run.

## Email delivery

If `RESEND_API_KEY` is empty, delivery is **mocked**. The workflow records
`provider: "mock"` with a masked recipient and the subject in the execution
log, and reports success, so the full flow can be shown without an email
account. If the key is set, emails go through Resend. Transient errors are
retried 3 times inside the run, and Convex retries the whole delivery with
exponential backoff (30s → 8m, 5 attempts) before marking it `dead` for
manual retry from the admin dashboard.
