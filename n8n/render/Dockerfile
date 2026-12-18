# n8n for Render's free tier (no persistent disk). The workflows are baked into
# the image and re-imported + published on every boot, so a restart or
# redeploy always comes back with the current workflows.
# Docker Hub copy of the official image (same digest as docker.n8n.io), used
# because docker.n8n.io rate-limits shared build hosts like Render's.
FROM n8nio/n8n:3.6.8@sha256:e58f2e66fe8f22ddc13445a3eb7bdbb9417e68fb24565fd680b1db87767ede04

COPY --chown=node:node n8n/workflows /workflows
COPY --chown=node:node n8n/render/start.sh /start.sh

ENTRYPOINT ["tini", "--", "/bin/sh", "/start.sh"]
