import assert from "node:assert/strict";
import test, { after, afterEach, before, beforeEach } from "node:test";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../../server/src/test/db-mock.ts";
import { MAX_JSON_BODY_BYTES } from "../../../lib/http/body.ts";
import { GET as getItems, POST as postItems } from "./items/route.ts";
import { GET as getItem, PATCH as patchItem } from "./items/[id]/route.ts";

const CAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const ORIGIN = "http://localhost:3100";
const OWNER = "owner@example.com";
const ITEMS = "/api/handbook/items";
const ITEM = `/api/handbook/items/${ITEM_ID}`;
const CHARSET = "application/json; charset=utf-8";
const VALIDATION_MESSAGE = "Periksa kembali data yang Anda kirim.";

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
  method: string,
  path: string,
  body?: string,
  overrides: Record<string, string> = {},
): Request {
  const headers = { origin: ORIGIN, "content-type": "application/json", ...overrides };
  return new Request(`http://localhost:3100${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
}

function payload(value: unknown): string {
  return JSON.stringify(value);
}

function validCreate() {
  return {
    categoryId: CAT_ID,
    title: "Item A",
    summary: "Ringkasan",
    contentJson: CONTENT,
  };
}

function itemRow() {
  return [ITEM_ID, CAT_ID, "Item A", "Ringkasan", CREATED, UPDATED];
}

function versionRow() {
  return [VERSION_ID, ITEM_ID, 1, "Draft", CONTENT, null, null, CREATED, UPDATED];
}

async function assertBodyError(response: Response, status: 400 | 413): Promise<void> {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), {
    error: { code: "VALIDATION_ERROR", message: VALIDATION_MESSAGE },
  });
}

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
  assertDbMockDone();
  resetDbMock();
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

test("POST: 401 without session and 403 for non-owner before body is read", async () => {
  stubSession(null);
  const unauthenticated = await postItems(request("POST", ITEMS, payload(validCreate())));
  assert.equal(unauthenticated.status, 401);
  assert.deepEqual(await unauthenticated.json(), {
    error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
  });

  stubSession("outsider@example.com");
  const forbidden = await postItems(request("POST", ITEMS, payload(validCreate())));
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), {
    error: { code: "FORBIDDEN", message: "Akun ini tidak memiliki akses." },
  });
});

test("POST: wrong origin is 403 and non-JSON Content-Type is 415", async () => {
  const wrongOrigin = await postItems(
    request("POST", ITEMS, payload(validCreate()), { origin: "https://evil.example" }),
  );
  assert.equal(wrongOrigin.status, 403);
  assert.deepEqual(await wrongOrigin.json(), {
    error: { code: "FORBIDDEN", message: "Origin request tidak diizinkan." },
  });

  const wrongMedia = await postItems(
    request("POST", ITEMS, payload(validCreate()), { "content-type": "text/plain" }),
  );
  assert.equal(wrongMedia.status, 415);
  assert.deepEqual(await wrongMedia.json(), {
    error: { code: "VALIDATION_ERROR", message: "Content-Type harus application/json." },
  });
});

test("POST: empty and malformed JSON are 400 VALIDATION_ERROR (approved deviation from Fastify 500)", async () => {
  await assertBodyError(await postItems(request("POST", ITEMS)), 400);
  await assertBodyError(await postItems(request("POST", ITEMS, "")), 400);
  await assertBodyError(await postItems(request("POST", ITEMS, "{")), 400);
});

test("POST: non-object JSON produces Fastify invalid_type details", async () => {
  const response = await postItems(request("POST", ITEMS, "[1,2]"));
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; message: string; details: Array<{ field: string; rule: string; message: string }> };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.equal(body.error.message, "Periksa kembali data yang Anda kirim.");
  assert.deepEqual(body.error.details[0], {
    field: "body",
    rule: "invalid_type",
    message: "Invalid input: expected object, received array",
  });
});

test("POST: oversized body is 413 without Content-Length and stops reading (approved deviation)", async () => {
  const chunk = new TextEncoder().encode("a".repeat(65536));
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });
  const oversizedRequest = new Request(`http://localhost:3100${ITEMS}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body,
    ...({ duplex: "half" } as Record<string, unknown>),
  });
  assert.equal(oversizedRequest.headers.get("content-length"), null);
  await assertBodyError(await postItems(oversizedRequest), 413);
  assert.ok(pulls >= 1, "body must be read");
  // Satu pull awal mengisi high-water mark; pull ke-17 melewati batas, lalu cancel.
  assert.ok(pulls <= MAX_JSON_BODY_BYTES / chunk.byteLength + 2, `pulls=${pulls} must stop at the limit`);
});

test("POST: validation errors keep field/rule/message details", async () => {
  const response = await postItems(
    request("POST", ITEMS, payload({ title: "  ", contentJson: { purpose: [] }, unexpected: 1 })),
  );
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; details: Array<{ field: string; rule: string }> };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.ok(body.error.details.some((detail) => detail.field === "title"));
  assert.ok(body.error.details.some((detail) => detail.field.startsWith("contentJson")));
  assert.ok(body.error.details.some((detail) => detail.rule === "unrecognized_keys"));
});

test("POST: missing category is 404 without INSERT", async () => {
  pushQuery({ pattern: /from "handbook_categories"/i, rows: [] });
  const response = await postItems(request("POST", ITEMS, payload(validCreate())));
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), {
    error: { code: "NOT_FOUND", message: "Kategori handbook tidak ditemukan." },
  });
});

test("POST: 201 keeps the Fastify data shape and JSON charset", async () => {
  pushQuery({ pattern: /from "handbook_categories"/i, rows: [[CAT_ID]] });
  pushQuery({ pattern: /insert into "handbook_items"/i, rows: [itemRow()] });
  pushQuery({ pattern: /insert into "handbook_item_versions"/i, rows: [versionRow()] });

  const response = await postItems(request("POST", ITEMS, payload(validCreate())));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const body = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.data), [
    "id",
    "categoryId",
    "title",
    "summary",
    "createdAt",
    "updatedAt",
    "initialVersion",
  ]);
  const version = body.data.initialVersion as Record<string, unknown>;
  assert.deepEqual(Object.keys(version), [
    "id",
    "version",
    "status",
    "approvedAt",
    "createdAt",
    "updatedAt",
    "handbookItemId",
    "contentJson",
    "changeNote",
  ]);
  assert.equal(version.version, 1);
  assert.equal(version.status, "Draft");
});

test("PATCH: 401/403/403 origin/415 follow the same guard order", async () => {
  stubSession(null);
  assert.equal((await patchItem(request("PATCH", ITEM, payload({ title: "x" })), { params: Promise.resolve({ id: ITEM_ID }) })).status, 401);

  stubSession("outsider@example.com");
  assert.equal((await patchItem(request("PATCH", ITEM, payload({ title: "x" })), { params: Promise.resolve({ id: ITEM_ID }) })).status, 403);

  stubSession(OWNER);
  const wrongOrigin = await patchItem(
    request("PATCH", ITEM, payload({ title: "x" }), { origin: "https://evil.example" }),
    { params: Promise.resolve({ id: ITEM_ID }) },
  );
  assert.equal(wrongOrigin.status, 403);

  const wrongMedia = await patchItem(
    request("PATCH", ITEM, payload({ title: "x" }), { "content-type": "text/plain" }),
    { params: Promise.resolve({ id: ITEM_ID }) },
  );
  assert.equal(wrongMedia.status, 415);
});

test("PATCH: invalid id is validated before DB access", async () => {
  const response = await patchItem(
    request("PATCH", "/api/handbook/items/not-a-uuid", payload({})),
    { params: Promise.resolve({ id: "not-a-uuid" }) },
  );
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; details: Array<{ field: string }> };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.equal(body.error.details[0]?.field, "id");
});

test("PATCH: empty object produces Fastify custom validation details", async () => {
  const response = await patchItem(request("PATCH", ITEM, payload({})), {
    params: Promise.resolve({ id: ITEM_ID }),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; details: Array<{ field: string; rule: string; message: string }> };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.deepEqual(body.error.details, [
    { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
  ]);
});

test("PATCH: missing item and missing category both return 404", async () => {
  pushQuery({ pattern: /update "handbook_items"/i, rows: [] });
  const missingItem = await patchItem(request("PATCH", ITEM, payload({ title: "Judul" })), {
    params: Promise.resolve({ id: ITEM_ID }),
  });
  assert.equal(missingItem.status, 404);
  assert.deepEqual(await missingItem.json(), {
    error: { code: "NOT_FOUND", message: "Item handbook tidak ditemukan." },
  });

  pushQuery({ pattern: /from "handbook_categories"/i, rows: [] });
  const missingCategory = await patchItem(
    request("PATCH", ITEM, payload({ categoryId: CAT_ID })),
    { params: Promise.resolve({ id: ITEM_ID }) },
  );
  assert.equal(missingCategory.status, 404);
  assert.deepEqual(await missingCategory.json(), {
    error: { code: "NOT_FOUND", message: "Kategori handbook tidak ditemukan." },
  });
});

test("PATCH: 200 updates metadata without querying versions", async () => {
  pushQuery({ pattern: /from "handbook_categories"/i, rows: [[CAT_ID]] });
  pushQuery({ pattern: /update "handbook_items"/i, rows: [itemRow()] });

  const response = await patchItem(
    request("PATCH", ITEM, payload({ title: "Item A", categoryId: CAT_ID })),
    { params: Promise.resolve({ id: ITEM_ID }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const body = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.data), [
    "id",
    "categoryId",
    "title",
    "summary",
    "createdAt",
    "updatedAt",
  ]);
});

test("GET handlers remain unchanged after adding mutations", async () => {
  pushQuery({ pattern: /from "handbook_items"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [] });
  const list = await getItems(request("GET", ITEMS));
  assert.equal(list.status, 200);
  assert.deepEqual(await list.json(), { data: [] });

  pushQuery({ pattern: /from "handbook_items"[\s\S]*limit/i, rows: [itemRow()] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*order by[\s\S]*"version" asc/i, rows: [] });
  const detail = await getItem(request("GET", ITEM), { params: Promise.resolve({ id: ITEM_ID }) });
  assert.equal(detail.status, 200);
  const body = (await detail.json()) as { data: { id: string; version: number; status: string } };
  assert.equal(body.data.id, ITEM_ID);
  assert.equal(body.data.version, 0);
  assert.equal(body.data.status, "Draft");
});
