import assert from "node:assert/strict";
import { test } from "node:test";
import { routeErrorResponse } from "./route-error.ts";
import { assertSameOriginJson } from "./same-origin.ts";

const ENV: Record<string, string> = {
  BETTER_AUTH_URL: "http://localhost:3100/",
  BETTER_AUTH_SECRET: "x".repeat(32),
  GOOGLE_CLIENT_ID: "fake-client-id",
  GOOGLE_CLIENT_SECRET: "fake-client-secret",
  DATABASE_URL: "postgresql://fake:fake@localhost:5432/fake",
  OWNER_EMAILS: "owner@example.com",
};
const KEYS = Object.keys(ENV);

async function withEnv<T>(fn: () => T | Promise<T>): Promise<T> {
  const previous = new Map(KEYS.map((key) => [key, process.env[key]]));
  for (const [key, value] of Object.entries(ENV)) process.env[key] = value;
  try {
    return await fn();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function jsonRequest(headers: Record<string, string>): Request {
  return new Request("http://localhost:3100/api/mutasi", { method: "POST", headers });
}

async function thrownResponse(request: Request): Promise<Response> {
  let caught: unknown;
  try {
    assertSameOriginJson(request);
  } catch (error) {
    caught = error;
  }
  assert.ok(caught, "assertSameOriginJson must reject this request");
  return routeErrorResponse(caught);
}

test("same-origin JSON: Origin, Referer fallback, charset, and case are accepted", async () => {
  await withEnv(() => {
    assert.doesNotThrow(() =>
      assertSameOriginJson(jsonRequest({ origin: "http://localhost:3100", "content-type": "application/json" })),
    );
    assert.doesNotThrow(() =>
      assertSameOriginJson(
        jsonRequest({ referer: "http://localhost:3100/dashboard", "content-type": "APPLICATION/JSON; charset=utf-8" }),
      ),
    );
  });
});

test("same-origin JSON: missing or cross-site Origin produces 403 FORBIDDEN envelope", async () => {
  await withEnv(async () => {
    const cases: Array<Record<string, string>> = [
      { "content-type": "application/json" },
      { origin: "https://evil.example", "content-type": "application/json" },
      { origin: "http://localhost:3000", "content-type": "application/json" },
      { origin: "not a url", "content-type": "application/json" },
    ];
    for (const headers of cases) {
      const response = await thrownResponse(jsonRequest(headers));
      assert.equal(response.status, 403);
      assert.deepEqual(await response.json(), {
        error: { code: "FORBIDDEN", message: "Origin request tidak diizinkan." },
      });
    }
  });
});

test("same-origin JSON: non-JSON Content-Type produces 415 VALIDATION_ERROR envelope", async () => {
  await withEnv(async () => {
    const response = await thrownResponse(
      jsonRequest({ origin: "http://localhost:3100", "content-type": "text/plain" }),
    );
    assert.equal(response.status, 415);
    assert.deepEqual(await response.json(), {
      error: { code: "VALIDATION_ERROR", message: "Content-Type harus application/json." },
    });
  });
});

test("routeErrorResponse: unexpected error becomes 500 INTERNAL_ERROR without leaking details", async () => {
  const response = routeErrorResponse(new Error("secret database detail"));
  assert.equal(response.status, 500);
  const text = await response.text();
  assert.match(text, /INTERNAL_ERROR/);
  assert.ok(!text.includes("secret database detail"));
});
