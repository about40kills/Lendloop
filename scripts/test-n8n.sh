#!/usr/bin/env bash
# Live security + behaviour checks for the n8n notification webhook and the
# Convex n8n endpoints. Requires: docker compose up -d, npx convex dev,
# and .env.n8n with the same secrets set on Convex.
#   bash scripts/test-n8n.sh
set -uo pipefail
cd "$(dirname "$0")/.."

WEBHOOK_SECRET=$(grep '^LENDLOOP_WEBHOOK_SECRET=' .env.n8n | cut -d= -f2)
INBOUND_SECRET=$(grep '^LENDLOOP_INBOUND_SECRET=' .env.n8n | cut -d= -f2)
N8N_URL=${N8N_URL:-http://localhost:5678/webhook/lendloop-notify}
CONVEX_SITE=${CONVEX_SITE:-http://127.0.0.1:3211}
pass=0; fail=0

sig() { printf '%s.%s' "$1" "$2" | openssl dgst -sha256 -hmac "$3" -hex | sed 's/.*= //'; }
check() { # name expected_status actual_status
  if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; pass=$((pass+1)); else echo "FAIL  $1 (expected $2, got $3)"; fail=$((fail+1)); fi
}
post() { # url body secret [timestamp] -> prints status code
  local ts=${4:-$(date +%s)}
  curl -s -o /tmp/lendloop-last.json -w "%{http_code}" -X POST "$1" -H 'Content-Type: application/json' \
    -H "X-LendLoop-Timestamp: $ts" -H "X-LendLoop-Signature: sha256=$(sig "$ts" "$2" "$3")" -d "$2"
}
event() {
  printf '{"attempt":1,"eventId":"%s","eventType":"loan_returned","loan":{"endDate":"2026-12-22","id":"loan-test","startDate":"2026-12-20","toolName":"Test Drill","url":"http://localhost:3000/dashboard/loans/loan-test"},"occurredAt":"2026-12-18T12:00:00.000Z","recipient":{"email":"test@example.com","firstName":"Test"}}' "$1"
}

echo "== n8n: request-notification webhook =="
ID="notify:loan_returned:script-$(date +%s)"
check "valid signed event delivered"    200 "$(post "$N8N_URL" "$(event "$ID")" "$WEBHOOK_SECRET")"
grep -q '"status":"sent"' /tmp/lendloop-last.json && echo "      -> $(cat /tmp/lendloop-last.json)"
check "duplicate eventId acknowledged"  200 "$(post "$N8N_URL" "$(event "$ID")" "$WEBHOOK_SECRET")"
grep -q '"duplicate":true' /tmp/lendloop-last.json && echo "      -> not re-sent: $(cat /tmp/lendloop-last.json)"
check "invalid signature rejected"      401 "$(post "$N8N_URL" "$(event x1)" "wrong-secret")"
check "expired timestamp rejected"      401 "$(post "$N8N_URL" "$(event x2)" "$WEBHOOK_SECRET" $(( $(date +%s) - 900 )))"
check "missing fields rejected"         400 "$(post "$N8N_URL" '{"eventId":"notify:x:bad","eventType":"loan_returned"}' "$WEBHOOK_SECRET")"
check "unsigned request rejected"       401 "$(curl -s -o /dev/null -w '%{http_code}' -X POST "$N8N_URL" -H 'Content-Type: application/json' -d "$(event x3)")"

echo "== Convex: n8n endpoints =="
RID="script-$(date +%s)"
check "valid signed query accepted"     200 "$(post "$CONVEX_SITE/n8n/overdue-loans" "{\"requestId\":\"$RID\"}" "$INBOUND_SECRET")"
check "replayed requestId rejected"     409 "$(post "$CONVEX_SITE/n8n/overdue-loans" "{\"requestId\":\"$RID\"}" "$INBOUND_SECRET")"
check "invalid signature rejected"      401 "$(post "$CONVEX_SITE/n8n/overdue-loans" "{\"requestId\":\"$RID-b\"}" "wrong-secret")"
check "expired timestamp rejected"      401 "$(post "$CONVEX_SITE/n8n/overdue-loans" "{\"requestId\":\"$RID-c\"}" "$INBOUND_SECRET" $(( $(date +%s) - 900 )))"
check "malformed write-back rejected"   400 "$(post "$CONVEX_SITE/n8n/reminder-result" "{\"requestId\":\"$RID-d\",\"status\":\"maybe\"}" "$INBOUND_SECRET")"

echo; echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
