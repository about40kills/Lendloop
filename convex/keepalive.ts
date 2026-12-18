/**
 * Keep-alive for n8n hosted on a free tier that sleeps after ~15 idle minutes.
 * Without it, n8n's 09:00 overdue-reminder schedule never fires and every
 * notification pays a cold start. Opt-in via N8N_KEEPALIVE=true.
 */
import { env, internalAction } from "./_generated/server";

export const pingN8n = internalAction({
  args: {},
  handler: async () => {
    if (env.N8N_KEEPALIVE !== "true" || !env.N8N_WEBHOOK_URL) return { pinged: false };
    const healthz = new URL("/healthz", env.N8N_WEBHOOK_URL).toString();
    try {
      const res = await fetch(healthz, { signal: AbortSignal.timeout(60_000) });
      return { pinged: true, status: res.status };
    } catch (e) {
      // A missed ping only means n8n may sleep; the outbox still retries.
      console.warn(`n8n keep-alive ping failed: ${e instanceof Error ? e.message : String(e)}`);
      return { pinged: true, status: 0 };
    }
  },
});
