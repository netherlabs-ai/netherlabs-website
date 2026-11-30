import assert from "node:assert/strict";
import test from "node:test";
import { handler, resolveBlobsTarget } from "../netlify/functions/intake-form.js";

const validPayload = {
  name: "Avery Stone",
  email: "avery@example.com",
  company: "Example Co",
  timing: "This quarter",
  workflow: "Document intake",
  challenge: "The review path takes too long and exceptions get lost.",
  source: "contact-page",
};

const blobs = Buffer.from(JSON.stringify({ url: "https://blobs.example/", token: "test-token" })).toString("base64");

const event = (payload, overrides = {}) => ({
  httpMethod: "POST",
  headers: { "content-type": "application/json", "x-nf-site-id": "site-1" },
  body: JSON.stringify(payload),
  blobs,
  ...overrides,
});

const env = (overrides = {}) => ({
  INTAKE_SINK_RETRY_ATTEMPTS: "2",
  INTAKE_SINK_TIMEOUT_MS: "1000",
  ...overrides,
});

test("stored submission returns success without logging submitted content", async () => {
  const calls = [];
  const logs = [];
  const original = console.info;
  console.info = (...args) => logs.push(args.join(" "));
  try {
    const result = await handler(event(validPayload), {
      env: env(),
      fetch: async (url, init) => { calls.push({ url, init }); return { status: 200 }; },
    });
    assert.equal(result.statusCode, 200);
    assert.equal(calls.length, 1);
    assert.match(String(calls[0].url), /^https:\/\/blobs\.example\/site-1\/site:contact-intake\/\d{4}-\d\d-\d\dT[\d-]+Z-[0-9a-f]{8}$/);
    assert.equal(calls[0].init.method, "PUT");
    assert.equal(calls[0].init.headers.authorization, "Bearer test-token");
    const stored = JSON.parse(calls[0].init.body);
    assert.equal(stored.email, validPayload.email);
    assert.equal(stored.challenge, validPayload.challenge);
    assert.equal(stored.recipient, "hello@netherlabs.ai");
    assert.equal(stored.flagged_for_review, false);
    assert.match(stored.received_at, /^\d{4}-\d\d-\d\dT/);
    assert.equal(JSON.parse(result.body).success, true);
    assert.equal(logs.join(" ").includes(validPayload.email), false);
    assert.equal(logs.join(" ").includes(validPayload.challenge), false);
  } finally { console.info = original; }
});

test("invalid requests fail before sink delivery", async () => {
  for (const [payload, status] of [
    [{ ...validPayload, email: "invalid" }, 422],
    [{ ...validPayload, name: "" }, 422],
    [{ ...validPayload, source: "unknown" }, 422],
    [{ ...validPayload, timing: "Someday" }, 422],
  ]) {
    let called = false;
    const result = await handler(event(payload), { env: env(), fetch: async () => { called = true; return { status: 200 }; } });
    assert.equal(result.statusCode, status);
    assert.equal(called, false);
  }
});

test("method, content type and body size gates fail closed", async () => {
  assert.equal((await handler({ httpMethod: "GET", headers: {}, body: "" })).statusCode, 405);
  assert.equal((await handler(event(validPayload, { headers: { "content-type": "text/plain" } }))).statusCode, 415);
  assert.equal((await handler({ httpMethod: "POST", headers: {}, body: "x".repeat(16_385) })).statusCode, 413);
});

test("blocked content does not reach the sink", async () => {
  let called = false;
  const result = await handler(event({ ...validPayload, challenge: "This is spam. Click here." }), {
    env: env(), fetch: async () => { called = true; return { status: 200 }; },
  });
  assert.equal(result.statusCode, 202);
  assert.equal(called, false);
});

test("sink errors retry twice and fail closed", async () => {
  let attempts = 0;
  const result = await handler(event(validPayload), {
    env: env(), fetch: async () => { attempts += 1; return { status: 503 }; },
  });
  assert.equal(result.statusCode, 502);
  assert.equal(attempts, 2);
});

test("missing Blobs context fails closed without a network call", async () => {
  for (const overrides of [{ blobs: undefined }, { headers: { "content-type": "application/json" } }, { blobs: "not-base64-json" }]) {
    let called = false;
    const result = await handler(event(validPayload, overrides), { env: env(), fetch: async () => { called = true; return { status: 200 }; } });
    assert.equal(result.statusCode, 502);
    assert.equal(called, false);
  }
});

test("Blobs target requires HTTPS, a token and a site id", () => {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64");
  assert.equal(resolveBlobsTarget(encode({ url: "http://blobs.example/", token: "t" }), "s"), null);
  assert.equal(resolveBlobsTarget(encode({ url: "https://blobs.example/" }), "s"), null);
  assert.equal(resolveBlobsTarget(encode({ url: "https://blobs.example/", token: "t" }), ""), null);
  assert.deepEqual(resolveBlobsTarget(encode({ url: "https://blobs.example/", token: "t" }), "s"), { url: "https://blobs.example/", token: "t", siteID: "s" });
});

test("all intake responses retain the production HSTS policy", async () => {
  for (const httpMethod of ["GET", "OPTIONS", "POST"]) {
    const result = await handler({ httpMethod, headers: {}, body: "{}" });
    assert.equal(result.headers["Strict-Transport-Security"], "max-age=63072000; includeSubDomains; preload");
  }
});
