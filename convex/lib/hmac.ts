/**
 * HMAC-SHA256 request signing shared by every Convex ⇄ n8n call.
 *
 * Canonical signing format (documented in docs/SECURITY.md):
 *
 *   body      = canonicalJson(payload)          // keys sorted recursively, no whitespace
 *   message   = `${timestamp}.${body}`          // timestamp = Unix seconds, as a string
 *   signature = hex(HMAC_SHA256(secret, message))
 *
 * Headers:
 *   X-LendLoop-Timestamp: <timestamp>
 *   X-LendLoop-Signature: sha256=<signature>
 *
 * Receivers verify over the exact body bytes they received, reject
 * timestamps outside ±MAX_SKEW_SECONDS, and compare signatures in constant
 * time. Uses Web Crypto so it runs in the Convex runtime and in tests.
 */

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const MAX_SKEW_SECONDS = 300;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** Deterministic JSON: object keys sorted recursively, undefined values dropped. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value as Json));
}

function sortKeys(value: Json): Json {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    const out: { [key: string]: Json } = {};
    for (const key of Object.keys(value).sort()) {
      const v = value[key];
      if (v !== undefined) out[key] = sortKeys(v);
    }
    return out;
  }
  return value;
}

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(message)));
}

/** Constant-time string comparison (length is not secret: both are hex SHA-256). */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signBody(
  secret: string,
  body: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): Promise<{ timestamp: string; signature: string }> {
  const timestamp = String(nowSeconds);
  const signature = await hmacSha256Hex(secret, `${timestamp}.${body}`);
  return { timestamp, signature: `sha256=${signature}` };
}

export type VerifyFailure = "missing_headers" | "bad_timestamp" | "expired" | "bad_signature";

export async function verifySignature(args: {
  secret: string;
  body: string;
  timestamp: string | null;
  signature: string | null;
  nowSeconds?: number;
}): Promise<{ ok: true } | { ok: false; reason: VerifyFailure }> {
  const { secret, body, timestamp, signature } = args;
  if (!timestamp || !signature) return { ok: false, reason: "missing_headers" };
  if (!/^\d{9,11}$/.test(timestamp)) return { ok: false, reason: "bad_timestamp" };
  const now = args.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(timestamp)) > MAX_SKEW_SECONDS) return { ok: false, reason: "expired" };
  const expected = `sha256=${await hmacSha256Hex(secret, `${timestamp}.${body}`)}`;
  if (!timingSafeEqual(expected, signature)) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}
