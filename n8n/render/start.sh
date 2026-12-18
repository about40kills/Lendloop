#!/bin/sh
# Boot script for n8n on Render. Workflows are already imported and published
# in the image (see Dockerfile). Render provides RENDER_EXTERNAL_HOSTNAME and
# PORT; n8n must listen on PORT for Render's port scan.
set -e

if [ -n "$RENDER_EXTERNAL_HOSTNAME" ]; then
  export N8N_HOST="$RENDER_EXTERNAL_HOSTNAME"
  export N8N_WEBHOOK_URL="${N8N_WEBHOOK_URL:-https://$RENDER_EXTERNAL_HOSTNAME/}"
fi
export N8N_PORT="${N8N_PORT:-${PORT:-5678}}"
export N8N_LISTEN_ADDRESS="${N8N_LISTEN_ADDRESS:-0.0.0.0}"

exec n8n start
