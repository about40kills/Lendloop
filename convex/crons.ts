import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Safety net for the outbox: re-drive notifications whose scheduled retry
// was lost or whose "sending" lease expired. Delivery itself is idempotent.
crons.interval("redrive notification outbox", { minutes: 5 }, internal.notifications.redriveDue, {});

// Replay-protection receipts only need to outlive the ±5 min timestamp window;
// keep them for 24h, then prune.
crons.interval("prune webhook receipts", { hours: 1 }, internal.automation.pruneReceipts, {});

// Keeps a sleep-on-idle n8n host awake so its daily schedule fires and
// webhooks don't hit a cold start. No-op unless N8N_KEEPALIVE=true.
crons.interval("keep n8n awake", { minutes: 10 }, internal.keepalive.pingN8n, {});

export default crons;
