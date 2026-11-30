import assert from "node:assert/strict";
import test, { after, afterEach, before, beforeEach } from "node:test";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../../server/src/test/db-mock.ts";
import { POST as postApprove } from "./items/[id]/approve/route.ts";
import { POST as postVersions } from "./items/[id]/versions/route.ts";

const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const APPROVED = new Date("2026-01-03T00:00:00.000Z");
const ORIGIN = "http://localhost:3100";
const OWNER = "owner@example.com";
const VERSIONS_PATH = `/api/handbook/items/${ITEM_ID}/versions`;
const APPROVE_PATH = `/api/handbook/items/${ITEM_ID}/approve`;
const CHARSET = "application/json; charset=utf-8";

const CONTENT = {
  purpose: [],
  whenToUse: [],
  procedure: [{ type: "paragraph", text: "Langkah" }],
  checklist: [],
  templates: [],
  deliverables: [],
  provenance: { labels: ["JASASAJA Supplement"] },
};

const envKeys = [
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "DATABASE_URL",
  "OWNER_EMAILS",
] as const;
const savedEnv: Record<string, string | undefined> = {};
const globalForAuth = globalThis as typeof globalThis & { __jasasajaAuth?: unknown };
const originalAuth = globalForAuth.__jasasajaAuth;

function stubSession(email: string | null): void {
  globalForAuth.__jasasajaAuth = {
    api: {
      getSession: async () =>
        email === null
          ? null
          : { user: { id: "user-1", email, name: "Owner" }, session: { id: "session-1" } },
    },
  };
}

function request(
  path: string,
  body?: string,
  overrides: Record<string, string> = {},
): Request {
  const headers = { origin: ORIGIN, "content-type": "application/json", ...overrides };
  return new Request(`http://localhost:3100${path}`, {
    method: "POST",
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

function params(id = ITEM_ID) {
  return { params: Promise.resolve({ id }) };
}

function versionRow(version = 1, status = "Draft", approvedAt: Date | null = null) {
  return [VERSION_ID, ITEM_ID, version, status, CONTENT, null, approvedAt, CREATED, UPDATED];
}

function validVersionBody() {
  return JSON.stringify({ contentJson: CONTENT, changeNote: "catatan" });
}

function validApproveBody() {
  return JSON.stringify({ versionId: VERSION_ID });
}

const routes = [
  { name: "POST versions", path: VERSIONS_PATH, handler: postVersions, body: validVersionBody },
  { name: "POST approve", path: APPROVE_PATH, handler: postApprove, body: validApproveBody },
] as const;

before(() => {
  for (const key of envKeys) savedEnv[key] = process.env[key];
  process.env.BETTER_AUTH_URL = ORIGIN;
  process.env.BETTER_AUTH_SECRET = "test-only-secret-0123456789abcdef0123456789";
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
  process.env.DATABASE_URL = "postgresql://test:test@localhost:5432/test";
  process.env.OWNER_EMAILS = OWNER;
  installDbMock();
});

beforeEach(() => {
  stubSession(OWNER);
});

afterEach(() => {
  try {
    assertDbMockDone();
  } finally {
    resetDbMock();
  }
});

after(async () => {
  await teardownDbMock();
  for (const key of envKeys) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  if (originalAuth === undefined) delete globalForAuth.__jasasajaAuth;
  else globalForAuth.__jasasajaAuth = originalAuth;
});

test("H7/H8: 401 tanpa sesi dan 403 non-owner sebelum body dibaca", async () => {
  for (const route of routes) {
    stubSession(null);
    const unauthenticated = await route.handler(request(route.path, route.body()), params());
    assert.equal(unauthenticated.status, 401, `${route.name}: status`);
    assert.deepEqual(await unauthenticated.json(), {
      error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
    });

    stubSession("outsider@example.com");
    const forbidden = await route.handler(request(route.path, route.body()), params());
    assert.equal(forbidden.status, 403, `${route.name}: status`);
    assert.deepEqual(await forbidden.json(), {
      error: { code: "FORBIDDEN", message: "Akun ini tidak memiliki akses." },
    });
  }
});

test("H7/H8: 403 origin salah dan 415 non-JSON sebelum body dibaca", async () => {
  for (const route of routes) {
    const wrongOrigin = await route.handler(
      request(route.path, route.body(), { origin: "https://evil.example" }),
      params(),
    );
    assert.equal(wrongOrigin.status, 403, `${route.name}: status`);
    assert.deepEqual(await wrongOrigin.json(), {
      error: { code: "FORBIDDEN", message: "Origin request tidak diizinkan." },
    });

    const wrongMedia = await route.handler(
      request(route.path, route.body(), { "content-type": "text/plain" }),
      params(),
    );
    assert.equal(wrongMedia.status, 415, `${route.name}: status`);
    assert.deepEqual(await wrongMedia.json(), {
      error: { code: "VALIDATION_ERROR", message: "Content-Type harus application/json." },
    });
  }
});

test("H7/H8: body kosong/rusak dan invalid -> 400 VALIDATION_ERROR", async () => {
  for (const route of routes) {
    for (const body of [undefined, "{", JSON.stringify({ unexpected: 1 })]) {
      const response = await route.handler(request(route.path, body), params());
      assert.equal(response.status, 400, `${route.name}: status`);
      const json = (await response.json()) as { error: { code: string; message: string } };
      assert.equal(json.error.code, "VALIDATION_ERROR");
      assert.equal(json.error.message, "Periksa kembali data yang Anda kirim.");
    }
  }
});

test("H7/H8: id UUID invalid -> 400 sebelum akses DB", async () => {
  for (const route of routes) {
    const response = await route.handler(request(route.path, route.body()), params("bukan-uuid"));
    assert.equal(response.status, 400, `${route.name}: status`);
    const json = (await response.json()) as { error: { code: string; details: unknown[] } };
    assert.equal(json.error.code, "VALIDATION_ERROR");
    assert.ok(json.error.details.length > 0);
  }
});

test("H7: item tidak ada -> 404", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [],
  });
  const response = await postVersions(request(VERSIONS_PATH, validVersionBody()), params());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: "NOT_FOUND", message: "Item handbook tidak ditemukan." },
  });
});

test("H8: item tidak ada -> 404 tanpa query versi", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [],
  });
  const response = await postApprove(request(APPROVE_PATH, validApproveBody()), params());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: "NOT_FOUND", message: "Item handbook tidak ditemukan." },
  });
});

test("H8: versi tidak ada pada item -> 404", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/i,
    rows: [],
  });
  const response = await postApprove(request(APPROVE_PATH, validApproveBody()), params());
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: "NOT_FOUND", message: "Versi handbook tidak ditemukan pada item ini." },
  });
});

test("H8: target bukan Draft -> 409 tanpa UPDATE", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/i,
    rows: [versionRow(1, "Approved", APPROVED)],
  });
  const response = await postApprove(request(APPROVE_PATH, validApproveBody()), params());
  assert.equal(response.status, 409);
  assert.deepEqual(await response.json(), {
    error: { code: "CONFLICT", message: "Hanya versi Draft yang dapat disetujui." },
  });
});

test("H7: sukses 201 dengan bentuk data Fastify", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /coalesce\(max\("version"\), 0\) from "handbook_item_versions"/i,
    rows: [[4]],
  });
  pushQuery({ pattern: /insert into "handbook_item_versions".*returning/i, rows: [versionRow(5)] });
  pushQuery({ pattern: /update "handbook_items" set "updated_at" = now\(\)/i, rows: [] });

  const response = await postVersions(request(VERSIONS_PATH, validVersionBody()), params());
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const json = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(json.data), [
    "id", "version", "status", "approvedAt", "createdAt", "updatedAt",
    "handbookItemId", "contentJson", "changeNote",
  ]);
  assert.equal(json.data.version, 5);
  assert.equal(json.data.status, "Draft");
});

test("H8: sukses 200 dengan bentuk data Fastify", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/i,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/i,
    rows: [versionRow(2, "Draft")],
  });
  pushQuery({ pattern: /update "handbook_item_versions" set .*<>/i, rows: [] });
  pushQuery({
    pattern: /update "handbook_item_versions" set .*"approved_at" = now\(\).*returning/i,
    rows: [versionRow(2, "Approved", APPROVED)],
  });
  pushQuery({ pattern: /update "handbook_items" set "updated_at" = now\(\)/i, rows: [] });

  const response = await postApprove(request(APPROVE_PATH, validApproveBody()), params());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const json = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(json.data), [
    "id", "version", "status", "approvedAt", "createdAt", "updatedAt",
    "handbookItemId", "contentJson", "changeNote",
  ]);
  assert.equal(json.data.status, "Approved");
  assert.ok(json.data.approvedAt);
});
