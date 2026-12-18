# n8n for Render's free tier (no persistent disk). The workflows are imported
# and published at BUILD time, so the image ships a ready SQLite database and a
# boot is just `n8n start`. Doing it at boot doesn't work: on 0.1 CPU each n8n
# CLI call takes minutes (it runs every migration first), and Render gives up
# when no port opens in time.
# Docker Hub copy of the official image (same digest as docker.n8n.io), used
# because docker.n8n.io rate-limits shared build hosts like Render's.
FROM n8nio/n8n:3.6.8@sha256:e58f2e66fe8f22ddc13445a3eb7bdbb9417e68fb24565fd680b1db87767ede04

COPY --chown=node:node n8n/workflows /workflows
COPY --chown=node:node n8n/render/start.sh /start.sh

# Workflows hold no credentials (secrets come from env vars), so the build-time
# encryption key protects nothing. Delete its config so the runtime
# N8N_ENCRYPTION_KEY is used without a key-mismatch error.
RUN n8n import:workflow --separate --input=/workflows \
 && for id in LendLoopErrors01 LendLoopNotify01 LendLoopOverdue1; do n8n publish:workflow --id="$id"; done \
 && rm -f /home/node/.n8n/config

ENTRYPOINT ["tini", "--", "/bin/sh", "/start.sh"]
