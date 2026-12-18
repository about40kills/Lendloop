# n8n for Render's free tier (no persistent disk). The workflows are baked into
# the image and re-imported + published on every boot, so a restart or
# redeploy always comes back with the current workflows.
FROM docker.n8n.io/n8nio/n8n:3.6.8

COPY --chown=node:node n8n/workflows /workflows
COPY --chown=node:node n8n/render/start.sh /start.sh

ENTRYPOINT ["tini", "--", "/bin/sh", "/start.sh"]
