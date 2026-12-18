// ---- shared helpers (prepended to every Code node by build-workflows.mjs) ----
const crypto = require('crypto');

/** Same canonical JSON as convex/lib/hmac.ts: keys sorted recursively. */
function canonicalJson(value) {
  const sort = (v) =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.keys(v).sort().reduce((o, k) => { if (v[k] !== undefined) o[k] = sort(v[k]); return o; }, {})
        : v;
  return JSON.stringify(sort(value));
}

/** HMAC-SHA256 over `${timestamp}.${body}`, as documented in docs/SECURITY.md. */
function sign(secret, body) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const digest = crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
  return { timestamp, signature: `sha256=${digest}` };
}

/** Build a signed request for the Convex HTTP API (fresh requestId = replay nonce). */
function signedConvexRequest(payload) {
  const secret = $env.LENDLOOP_INBOUND_SECRET;
  if (!secret) throw new Error('LENDLOOP_INBOUND_SECRET is not configured');
  const body = canonicalJson({ requestId: `n8n-${crypto.randomUUID()}`, ...payload });
  return { body, ...sign(secret, body) };
}

/** Never put full addresses in execution logs. */
function maskEmail(email) {
  const [user, domain] = String(email).split('@');
  return `${user.slice(0, 1)}***@${domain}`;
}

/**
 * Deliver an email via Resend, or record a mock delivery when no API key is
 * configured. Retries transient failures (3 attempts, 1s/2s backoff).
 */
async function deliverEmail(helpers, { to, subject, text, idempotencyKey }) {
  const apiKey = $env.RESEND_API_KEY;
  if (!apiKey) {
    return { status: 'sent', provider: 'mock', preview: { to: maskEmail(to), subject } };
  }
  const from = $env.EMAIL_FROM_ADDRESS || 'LendLoop <onboarding@resend.dev>';
  let lastError = 'unknown';
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await helpers.httpRequest({
        method: 'POST',
        url: 'https://api.resend.com/emails',
        headers: { Authorization: `Bearer ${apiKey}`, 'Idempotency-Key': idempotencyKey },
        body: { from, to: [to], subject, text },
        json: true,
        timeout: 10000,
      });
      return { status: 'sent', provider: 'resend' };
    } catch (err) {
      const code = err.httpCode || err.statusCode || err.code || 'network';
      lastError = `Email provider error (${code})`;
      // 4xx other than 429 will not succeed on retry.
      if (/^4\d\d$/.test(String(code)) && String(code) !== '429') break;
      if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
  return { status: 'failed', provider: 'resend', errorMessage: lastError };
}
// ---- end shared helpers ----
