// Verifies an incoming LendLoop notification event:
// HMAC signature, timestamp window, payload schema, and duplicate eventIds.
const MAX_SKEW_SECONDS = 300;
const EVENT_TYPES = ['borrow_request_created', 'borrow_request_approved', 'borrow_request_declined', 'loan_returned'];

const item = $input.first().json;
const headers = item.headers || {};
const reject = (httpStatus, reason) => [{ json: { valid: false, httpStatus, reason } }];

const secret = $env.LENDLOOP_WEBHOOK_SECRET;
if (!secret) return reject(503, 'not_configured');

const timestamp = headers['x-lendloop-timestamp'];
const signature = headers['x-lendloop-signature'];
if (!timestamp || !signature) return reject(401, 'missing_signature');
if (!/^\d{9,11}$/.test(timestamp)) return reject(401, 'bad_timestamp');
if (Math.abs(Date.now() / 1000 - Number(timestamp)) > MAX_SKEW_SECONDS) return reject(401, 'expired');

// Convex signs canonical JSON, so re-canonicalising the parsed body
// reproduces the exact signed bytes.
const body = canonicalJson(item.body);
const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
const a = Buffer.from(expected);
const b = Buffer.from(String(signature));
if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return reject(401, 'bad_signature');

// Schema validation (after authentication, so unauthenticated callers learn nothing).
const e = item.body || {};
const str = (s, max) => typeof s === 'string' && s.length > 0 && s.length <= max;
const date = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const valid =
  str(e.eventId, 100) &&
  EVENT_TYPES.includes(e.eventType) &&
  e.loan && str(e.loan.id, 64) && str(e.loan.toolName, 100) && date(e.loan.startDate) && date(e.loan.endDate) &&
  e.recipient && str(e.recipient.email, 254) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e.recipient.email);
if (!valid) return reject(400, 'invalid_payload');

// Idempotency: if this eventId was already delivered (e.g. Convex retried
// after losing our response), acknowledge without sending again.
const store = $getWorkflowStaticData('global');
store.sentEvents = store.sentEvents || {};
const previous = store.sentEvents[e.eventId];
return [{ json: { valid: true, duplicate: !!previous, previousProvider: previous || null, event: e } }];
