import assert from "node:assert/strict";
import test, { after, afterEach, before, beforeEach } from "node:test";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../../server/src/test/db-mock.ts";
import { GET as getCategories } from "./categories/route.ts";
import { GET as getItems } from "./items/route.ts";
import { GET as getDetail } from "./items/[id]/route.ts";
import { GET as getVersions } from "./items/[id]/versions/route.ts";

const CAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const CONTENT = { purpose: [{ type: "paragraph", text: "Tujuan" }] };
const OWNER = "owner@example.com";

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

function context(id: string) {
  return { params: Promise.resolve({ id }) };
}

function itemRow() {
  return [
    ITEM_ID,
    CAT_ID,
    "Item A",
    "Ringkasan",
    CREATED,
    UPDATED,
  ];
}

function versionRow(version: number, status: "Draft" | "Approved" | "Deprecated") {
  return [
    VERSION_ID,
    ITEM_ID,
    version,
    status,
    CONTENT,
    null,
    status === "Approved" ? CREATED : null,
    CREATED,
    UPDATED,
  ];
}

before(() => {
  for (const key of envKeys) savedEnv[key] = process.env[key];
  // Nilai PALSU, hanya untuk mengaktifkan env reader; bukan secret asli.
  process.env.BETTER_AUTH_URL = "http://localhost:3100";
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

test("401 without a session, 403 for a non-owner (guard runs first)", async () => {
  stubSession(null);
  const unauthenticated = await getCategories(new Request("http://localhost:3100/api/handbook/categories"));
  assert.equal(unauthenticated.status, 401);
  assert.match(unauthenticated.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(await unauthenticated.json(), {
    error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
  });

  stubSession("outsider@example.com");
  const forbidden = await getCategories(new Request("http://localhost:3100/api/handbook/categories"));
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), {
    error: { code: "FORBIDDEN", message: "Akun ini tidak memiliki akses." },
  });
});

test("400 for invalid id and invalid/repeated query keys", async () => {
  const badId = await getDetail(
    new Request("http://localhost:3100/api/handbook/items/bukan-uuid"),
    context("bukan-uuid"),
  );
  assert.equal(badId.status, 400);
  assert.equal(badId.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual(await badId.json(), {
    error: {
      code: "VALIDATION_ERROR",
      message: "Periksa kembali data yang Anda kirim.",
      details: [
        { field: "id", rule: "invalid_format", message: "Parameter id harus UUID yang valid." },
      ],
    },
  });

  const badStatus = await getItems(new Request("http://localhost:3100/api/handbook/items?status=Invalid"));
  assert.equal(badStatus.status, 400);
  assert.deepEqual((await badStatus.json()).error.details[0].field, "status");

  const repeated = await getItems(new Request("http://localhost:3100/api/handbook/items?q=a&q=b"));
  assert.equal(repeated.status, 400);
  assert.deepEqual((await repeated.json()).error.details[0], {
    field: "q",
    rule: "invalid_type",
    message: "Invalid input: expected string, received array",
  });
});

test("404 for missing item on detail and versions", async () => {
  pushQuery({ pattern: /from "handbook_items"[\s\S]*limit/i, rows: [] });
  const detail = await getDetail(
    new Request(`http://localhost:3100/api/handbook/items/${ITEM_ID}`),
    context(ITEM_ID),
  );
  assert.equal(detail.status, 404);
  assert.deepEqual(await detail.json(), {
    error: { code: "NOT_FOUND", message: "Item handbook tidak ditemukan." },
  });

  pushQuery({ pattern: /from "handbook_items"[\s\S]*limit/i, rows: [] });
  const versions = await getVersions(
    new Request(`http://localhost:3100/api/handbook/items/${ITEM_ID}/versions`),
    context(ITEM_ID),
  );
  assert.equal(versions.status, 404);
  assert.deepEqual(await versions.json(), {
    error: { code: "NOT_FOUND", message: "Item handbook tidak ditemukan." },
  });
});

test("200 responses keep Fastify data shape and JSON charset", async () => {
  pushQuery({
    pattern: /from "handbook_categories"[\s\S]*order by/i,
    rows: [[CAT_ID, "Kategori", "Desc", 1, CREATED, UPDATED]],
  });
  const categories = await getCategories(new Request("http://localhost:3100/api/handbook/categories"));
  assert.equal(categories.status, 200);
  assert.equal(categories.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual(await categories.json(), {
    data: [
      {
        id: CAT_ID,
        name: "Kategori",
        description: "Desc",
        sortOrder: 1,
        createdAt: CREATED.toISOString(),
        updatedAt: UPDATED.toISOString(),
      },
    ],
  });

  pushQuery({ pattern: /from "handbook_items"[\s\S]*order by/i, rows: [itemRow()] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*order by/i, rows: [versionRow(1, "Draft")] });
  const items = await getItems(new Request("http://localhost:3100/api/handbook/items"));
  assert.equal(items.status, 200);
  const itemsBody = await items.json();
  assert.equal(itemsBody.data[0].title, "Item A");
  assert.equal(itemsBody.data[0].status, "Draft");
  assert.equal(itemsBody.data[0].version, 1);
  assert.deepEqual(itemsBody.data[0].latestVersion, {
    id: VERSION_ID,
    version: 1,
    status: "Draft",
    approvedAt: null,
    createdAt: CREATED.toISOString(),
    updatedAt: UPDATED.toISOString(),
  });

  pushQuery({ pattern: /from "handbook_items"[\s\S]*limit/i, rows: [itemRow()] });
  pushQuery({
    pattern: /from "handbook_item_versions"[\s\S]*order by/i,
    rows: [versionRow(1, "Approved")],
  });
  const detail = await getDetail(
    new Request(`http://localhost:3100/api/handbook/items/${ITEM_ID}`),
    context(ITEM_ID),
  );
  assert.equal(detail.status, 200);
  const detailBody = await detail.json();
  assert.deepEqual(detailBody.data.activeVersion.contentJson, CONTENT);
  assert.equal(detailBody.data.versions.length, 1);
  assert.equal(detailBody.data.latestVersion.status, "Approved");
  assert.equal("contentJson" in detailBody.data.latestVersion, false);

  pushQuery({ pattern: /from "handbook_items"[\s\S]*limit/i, rows: [[ITEM_ID]] });
  pushQuery({
    pattern: /from "handbook_item_versions"[\s\S]*order by[\s\S]*desc/i,
    rows: [versionRow(2, "Approved"), versionRow(1, "Draft")],
  });
  const versions = await getVersions(
    new Request(`http://localhost:3100/api/handbook/items/${ITEM_ID}/versions`),
    context(ITEM_ID),
  );
  assert.equal(versions.status, 200);
  assert.deepEqual(
    (await versions.json()).data.map((v: { version: number }) => v.version),
    [2, 1],
  );
});
