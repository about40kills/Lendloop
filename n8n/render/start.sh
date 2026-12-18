#!/bin/sh
# Boot script for n8n on Render. Render provides RENDER_EXTERNAL_HOSTNAME.
set -e

if [ -n "$RENDER_EXTERNAL_HOSTNAME" ]; then
  export N8N_HOST="$RENDER_EXTERNAL_HOSTNAME"
  export N8N_WEBHOOK_URL="${N8N_WEBHOOK_URL:-https://$RENDER_EXTERNAL_HOSTNAME/}"
fi

# Workflow IDs are fixed, so re-importing on each boot is idempotent.
for f in /workflows/*.json; do
  n8n import:workflow --input="$f"
done
for id in LendLoopErrors01 LendLoopNotify01 LendLoopOverdue1; do
  n8n publish:workflow --id="$id"
done

exec n8n start
