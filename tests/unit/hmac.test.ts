import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  canonicalJson,
  hmacSha256Hex,
  signBody,
  timingSafeEqual,
  verifySignature,
} from "../../convex/lib/hmac";

const SECRET = "test-secret-value";
const NOW = 1_800_000_000;

describe("canonicalJson", () => {
  it("sorts keys recursively and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: [{ z: 1, y: 2 }], c: undefined } })).toBe(
      '{"a":{"d":[{"y":2,"z":1}]},"b":1}',
    );
  });
  it("is stable regardless of insertion order", () => {
    expect(canonicalJson({ x: 1, y: 2 })).toBe(canonicalJson({ y: 2, x: 1 }));
  });
});

describe("HMAC signing", () => {
  it("matches Node's crypto (the implementation n8n uses)", async () => {
    const message = `${NOW}.{"a":1}`;
    const expected = createHmac("sha256", SECRET).update(message).digest("hex");
    expect(await hmacSha256Hex(SECRET, message)).toBe(expected);
  });

  it("round-trips sign → verify", async () => {
    const body = canonicalJson({ eventId: "e1", eventType: "loan_returned" });
    const { timestamp, signature } = await signBody(SECRET, body, NOW);
    expect(signature).toMatch(/^sha256=[a-f0-9]{64}$/);
    expect(await verifySignature({ secret: SECRET, body, timestamp, signature, nowSeconds: NOW })).toEqual({
      ok: true,
    });
  });

  it("rejects a tampered body", async () => {
    const { timestamp, signature } = await signBody(SECRET, '{"a":1}', NOW);
    const result = await verifySignature({ secret: SECRET, body: '{"a":2}', timestamp, signature, nowSeconds: NOW });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects the wrong secret", async () => {
    const { timestamp, signature } = await signBody("other", '{"a":1}', NOW);
    const result = await verifySignature({ secret: SECRET, body: '{"a":1}', timestamp, signature, nowSeconds: NOW });
    expect(result).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("rejects expired and future timestamps (±300s)", async () => {
    const { timestamp, signature } = await signBody(SECRET, "{}", NOW - 301);
    expect(await verifySignature({ secret: SECRET, body: "{}", timestamp, signature, nowSeconds: NOW })).toEqual({
      ok: false,
      reason: "expired",
    });
    const future = await signBody(SECRET, "{}", NOW + 301);
    expect(
      await verifySignature({ secret: SECRET, body: "{}", ...future, nowSeconds: NOW }),
    ).toEqual({ ok: false, reason: "expired" });
    const edge = await signBody(SECRET, "{}", NOW - 300);
    expect((await verifySignature({ secret: SECRET, body: "{}", ...edge, nowSeconds: NOW })).ok).toBe(true);
  });

  it("rejects missing or malformed headers", async () => {
    expect(await verifySignature({ secret: SECRET, body: "{}", timestamp: null, signature: "x" })).toEqual({
      ok: false,
      reason: "missing_headers",
    });
    expect(
      await verifySignature({ secret: SECRET, body: "{}", timestamp: "yesterday", signature: "sha256=00" }),
    ).toEqual({ ok: false, reason: "bad_timestamp" });
  });
});

describe("timingSafeEqual", () => {
  it("compares correctly", () => {
    expect(timingSafeEqual("abc", "abc")).toBe(true);
    expect(timingSafeEqual("abc", "abd")).toBe(false);
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});
