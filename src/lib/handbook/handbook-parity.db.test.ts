// Paritas baca Handbook: scratch DB nyata + migrasi SQL yang sama, Fastify app.inject
// versus Route Handler Next (Request -> Response). Mengikuti pola
// server/src/modules/integration-handbook-project.db.test.ts.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import pg from "pg";
import Fastify, { type FastifyInstance } from "fastify";
import { registerApiErrorHandlers } from "../../../server/src/app.ts";
import { authGuard } from "../../../server/src/modules/shared/core/auth/guard.ts";
import { createSession } from "../../../server/src/modules/shared/core/auth/sessions.ts";
import { closeDb } from "../../../server/src/modules/shared/core/db.ts";
import { registerHandbookRoutes } from "../../../server/src/modules/handbook/routes.ts";
import { GET as getCategories } from "../../app/api/handbook/categories/route.ts";
import { GET as getItems } from "../../app/api/handbook/items/route.ts";
import { GET as getItem } from "../../app/api/handbook/items/[id]/route.ts";
import { GET as getVersions } from "../../app/api/handbook/items/[id]/versions/route.ts";

const { Client } = pg;

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const SCRATCH_DB_NAME = process.env.IT_HANDBOOK_PARITY_DB_NAME?.trim() || "jasasaja_os_handbook_parity_test";
const APP_ORIGIN = "http://localhost:3100";

const CAT_A = "11111111-1111-4111-8111-111111111111";
const CAT_B = "22222222-2222-4222-8222-222222222222";
const ITEM_APPROVED = "33333333-3333-4333-8333-333333333333";
const ITEM_DRAFT = "44444444-4444-4444-8444-444444444444";
const ITEM_DEPRECATED = "55555555-5555-4555-8555-555555555555";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const CONTENT = { purpose: [{ type: "paragraph", text: "Tujuan" }] };

type Outcome = { status: number; text: string; body: unknown };

function scratchDbUrl(): string {
  const u = new URL(ADMIN_DB_URL);
  u.pathname = `/${SCRATCH_DB_NAME}`;
  return u.toString();
}

async function canConnect(): Promise<boolean> {
  const client = new Client({ connectionString: ADMIN_DB_URL, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function adminQuery(sql: string, params?: unknown[]) {
  const client = new Client({ connectionString: ADMIN_DB_URL });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

async function recreateScratchDb(): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [SCRATCH_DB_NAME],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}"`);
  await adminQuery(`CREATE DATABASE "${SCRATCH_DB_NAME}"`);
}

async function dropScratchDb(): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [SCRATCH_DB_NAME],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}"`);
}

async function applyMigrations(): Promise<void> {
  const migrationsDir = path.resolve(process.cwd(), "server/src/db/migrations");
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  const client = new Client({ connectionString: scratchDbUrl() });
  await client.connect();
  try {
    for (const file of files) {
      const raw = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      for (const stmt of raw.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await client.query(stmt);
      }
    }
  } finally {
    await client.end();
  }
}

async function seedScratch(): Promise<void> {
  const client = new Client({ connectionString: scratchDbUrl() });
  await client.connect();
  try {
    await client.query(
      `INSERT INTO handbook_categories (id, name, description, sort_order, created_at, updated_at) VALUES
        ($1, 'Cat Z', 'urutan kedua', 2, $3, $4),
        ($2, 'Cat A', 'urutan pertama', 1, $3, $4)`,
      [CAT_A, CAT_B, CREATED, UPDATED],
    );
    await client.query(
      `INSERT INTO handbook_items (id, category_id, title, summary, created_at, updated_at) VALUES
        ($1, $4, 'Alpha 50%_Off', 'Ringkasan alpha', $6, $7),
        ($2, $4, 'Beta 50 off', 'Ringkasan beta', $8, $9),
        ($3, $5, 'Gamma Deprecated', 'Ringkasan gamma', $10, $11)`,
      [
        ITEM_APPROVED,
        ITEM_DRAFT,
        ITEM_DEPRECATED,
        CAT_A,
        CAT_B,
        CREATED,
        UPDATED,
        new Date("2026-01-03T00:00:00.000Z"),
        new Date("2026-01-04T00:00:00.000Z"),
        new Date("2026-01-05T00:00:00.000Z"),
        new Date("2026-01-06T00:00:00.000Z"),
      ],
    );
    await client.query(
      `INSERT INTO handbook_item_versions
        (id, handbook_item_id, version, status, content_json, change_note, approved_at, created_at, updated_at)
       VALUES
        ($1,  $4, 1, 'Approved',   $7::jsonb, 'v1', $12, $13, $14),
        ($2,  $4, 2, 'Draft',      $8::jsonb, 'v2', null, $15, $16),
        ($3,  $4, 3, 'Deprecated', $9::jsonb, 'v3', null, $17, $18),
        ($5,  $6, 1, 'Draft',      $8::jsonb, null, null, $19, $20),
        ($11, $10, 1, 'Deprecated',$9::jsonb, null, null, $21, $22)`,
      [
        "aaaaaaa1-0000-4000-8000-000000000001",
        "aaaaaaa2-0000-4000-8000-000000000002",
        "aaaaaaa3-0000-4000-8000-000000000003",
        ITEM_APPROVED,
        "aaaaaaa5-0000-4000-8000-000000000005",
        ITEM_DRAFT,
        JSON.stringify(CONTENT),
        JSON.stringify({ ...CONTENT, purpose: [{ type: "paragraph", text: "Draft" }] }),
        JSON.stringify({ ...CONTENT, purpose: [{ type: "paragraph", text: "Deprecated" }] }),
        ITEM_DEPRECATED,
        "aaaaaa11-0000-4000-8000-000000000011",
        CREATED,
        UPDATED,
        new Date("2026-01-03T00:00:00.000Z"),
        new Date("2026-01-04T00:00:00.000Z"),
        new Date("2026-01-05T00:00:00.000Z"),
        new Date("2026-01-06T00:00:00.000Z"),
        new Date("2026-01-07T00:00:00.000Z"),
        new Date("2026-01-08T00:00:00.000Z"),
        new Date("2026-01-09T00:00:00.000Z"),
        new Date("2026-01-10T00:00:00.000Z"),
        new Date("2026-01-11T00:00:00.000Z"),
      ],
    );
  } finally {
    await client.end();
  }
}

const dbReady = await canConnect();

if (!dbReady) {
  test("handbook parity (scratch DB) - skipped (postgres unavailable)", {
    skip: "postgres unavailable at IT_ADMIN_DATABASE_URL/DATABASE_URL/default",
  }, () => {});
} else {
  let app: FastifyInstance;
  let cookie = "";
  const savedEnv: Record<string, string | undefined> = {};
  const envKeys = [
    "DATABASE_URL",
    "APP_BASE_URL",
    "SESSION_COOKIE_NAME",
    "SESSION_COOKIE_SECURE",
    "ALLOWED_ORIGINS",
    "BETTER_AUTH_URL",
    "BETTER_AUTH_SECRET",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "OWNER_EMAILS",
  ];
  const globalForAuth = globalThis as typeof globalThis & { __jasasajaAuth?: unknown };
  const originalAuth = globalForAuth.__jasasajaAuth;
  const outcomes: Array<{ case: string; status: number; bytes: number }> = [];

  before(async () => {
    for (const key of envKeys) savedEnv[key] = process.env[key];
    process.env.APP_BASE_URL = APP_ORIGIN;
    process.env.SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME?.trim() || "jasasaja_session";
    process.env.SESSION_COOKIE_SECURE = "false";
    process.env.ALLOWED_ORIGINS = APP_ORIGIN;
    process.env.BETTER_AUTH_URL = APP_ORIGIN;
    // Nilai PALSU; hanya untuk readAuthEnv(), bukan secret produksi.
    process.env.BETTER_AUTH_SECRET = "test-only-secret-0123456789abcdef0123456789";
    process.env.GOOGLE_CLIENT_ID = "test-client";
    process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
    process.env.OWNER_EMAILS = "owner@example.com";

    await closeDb();
    await recreateScratchDb();
    await applyMigrations();
    await seedScratch();

    process.env.DATABASE_URL = scratchDbUrl();
    await closeDb(); // getDb() dipakai ulang oleh Fastify DAN Next; satu pool yang sama.

    app = Fastify();
    app.addHook("preHandler", authGuard);
    registerHandbookRoutes(app);
    registerApiErrorHandlers(app);
    await app.ready();

    const created = await createSession({ ownerSubject: "parity-owner", ownerEmail: "owner@example.com" });
    cookie = `${process.env.SESSION_COOKIE_NAME}=${created.sessionToken}`;

    // requireOwner di-stub: sesi Next yang sah untuk owner yang sama.
    globalForAuth.__jasasajaAuth = {
      api: {
        getSession: async () => ({
          user: { id: "next-owner", email: "owner@example.com", name: "Owner" },
          session: { id: "next-session" },
        }),
      },
    };
  });

  after(async () => {
    if (app) await app.close();
    await closeDb();
    await dropScratchDb().catch(() => {});
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    if (originalAuth === undefined) delete globalForAuth.__jasasajaAuth;
    else globalForAuth.__jasasajaAuth = originalAuth;
    console.log(`HANDBOOK_PARITY_CASES ${JSON.stringify(outcomes)}`);
  });

  async function fastifyGet(urlPath: string): Promise<Outcome> {
    const response = await app.inject({ method: "GET", url: urlPath, headers: { cookie } });
    return { status: response.statusCode, text: response.body, body: response.json() };
  }

  async function nextGet(urlPath: string, id?: string): Promise<Outcome> {
    const request = new Request(`http://localhost:3100${urlPath}`);
    let response: Response;
    if (urlPath.startsWith("/api/handbook/categories")) {
      response = await getCategories(request);
    } else if (urlPath.startsWith("/api/handbook/items/") && urlPath.endsWith("/versions")) {
      assert.ok(id, "id required for versions");
      response = await getVersions(request, { params: Promise.resolve({ id }) });
    } else if (urlPath.startsWith("/api/handbook/items/")) {
      assert.ok(id, "id required for detail");
      response = await getItem(request, { params: Promise.resolve({ id }) });
    } else {
      response = await getItems(request);
    }
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) };
  }

  async function parity(name: string, urlPath: string, id?: string): Promise<Outcome> {
    const fastify = await fastifyGet(urlPath);
    const next = await nextGet(urlPath, id);
    assert.equal(next.status, fastify.status, `${name}: status`);
    assert.deepEqual(next.body, fastify.body, `${name}: body`);
    // Membandingkan teks JSON juga menangkap beda urutan field, bukan hanya nilai.
    assert.equal(next.text, fastify.text, `${name}: serialized body / field order`);
    outcomes.push({ case: name, status: fastify.status, bytes: fastify.text.length });
    return fastify;
  }

  test("categories: urutan sort_order lalu nama", async () => {
    const result = await parity("categories", "/api/handbook/categories");
    assert.deepEqual(
      (result.body as { data: Array<{ name: string }> }).data.map((row) => row.name),
      ["Cat A", "Cat Z"],
    );
  });

  test("items: tanpa filter mengembalikan semua item", async () => {
    const result = await parity("items/all", "/api/handbook/items");
    assert.equal((result.body as { data: unknown[] }).data.length, 3);
  });

  test("items: q cocok, tidak cocok, karakter khusus, dan kunci berulang", async () => {
    const match = await parity("items/q-match", "/api/handbook/items?q=50%20off");
    assert.equal((match.body as { data: unknown[] }).data.length, 1);

    const noMatch = await parity("items/q-no-match", "/api/handbook/items?q=tidak-ada");
    assert.deepEqual(noMatch.body, { data: [] });

    // "50%_off" disanitasi jadi "50 off": hanya judul Beta yang cocok,
    // wildcard LIKE tidak boleh mencocokkan judul Alpha yang memuat % dan _ literal.
    const special = await parity("items/q-special", "/api/handbook/items?q=50%25_off");
    const specialData = (special.body as { data: Array<{ title: string }> }).data;
    assert.deepEqual(specialData.map((row) => row.title), ["Beta 50 off"]);

    const emptyTerm = await parity("items/q-wildcard-only", "/api/handbook/items?q=%25");
    assert.equal((emptyTerm.body as { data: unknown[] }).data.length, 3);

    const repeated = await parity("items/q-repeated", "/api/handbook/items?q=a&q=b");
    assert.equal(repeated.status, 400);
  });

  test("items: categoryId valid, tidak ada, dan invalid", async () => {
    const valid = await parity("items/category-valid", `/api/handbook/items?categoryId=${CAT_A}`);
    assert.equal((valid.body as { data: unknown[] }).data.length, 2);

    const absent = await parity("items/category-absent", `/api/handbook/items?categoryId=${MISSING_UUID}`);
    assert.deepEqual(absent.body, { data: [] });

    const invalid = await parity("items/category-invalid", "/api/handbook/items?categoryId=invalid");
    assert.equal(invalid.status, 400);
  });

  test("items: status Approved, Draft, Deprecated, dan tidak valid", async () => {
    const approved = await parity("items/status-approved", "/api/handbook/items?status=Approved");
    assert.deepEqual(
      (approved.body as { data: Array<{ id: string }> }).data.map((row) => row.id),
      [ITEM_APPROVED],
    );

    const draft = await parity("items/status-draft", "/api/handbook/items?status=Draft");
    assert.deepEqual(
      (draft.body as { data: Array<{ id: string }> }).data.map((row) => row.id),
      [ITEM_DRAFT],
    );

    const deprecated = await parity("items/status-deprecated", "/api/handbook/items?status=Deprecated");
    assert.deepEqual(
      (deprecated.body as { data: Array<{ id: string }> }).data.map((row) => row.id),
      [ITEM_DEPRECATED],
    );

    const invalid = await parity("items/status-invalid", "/api/handbook/items?status=Invalid");
    assert.equal(invalid.status, 400);
  });

  test("detail: ada, tidak ada, uuid invalid", async () => {
    const found = await parity("item/found", `/api/handbook/items/${ITEM_APPROVED}`, ITEM_APPROVED);
    const detail = (found.body as { data: { status: string; version: number; versions: unknown[] } }).data;
    assert.equal(detail.status, "Approved");
    assert.equal(detail.version, 1);
    assert.equal(detail.versions.length, 3);

    const missing = await parity("item/missing", `/api/handbook/items/${MISSING_UUID}`, MISSING_UUID);
    assert.equal(missing.status, 404);

    const invalid = await parity("item/invalid-id", "/api/handbook/items/bukan-uuid", "bukan-uuid");
    assert.equal(invalid.status, 400);
  });

  test("versions: ada (DESC), tidak ada, uuid invalid", async () => {
    const found = await parity(
      "versions/found",
      `/api/handbook/items/${ITEM_APPROVED}/versions`,
      ITEM_APPROVED,
    );
    assert.deepEqual(
      (found.body as { data: Array<{ version: number }> }).data.map((row) => row.version),
      [3, 2, 1],
    );

    const missing = await parity(
      "versions/missing",
      `/api/handbook/items/${MISSING_UUID}/versions`,
      MISSING_UUID,
    );
    assert.equal(missing.status, 404);

    const invalid = await parity(
      "versions/invalid-id",
      "/api/handbook/items/bukan-uuid/versions",
      "bukan-uuid",
    );
    assert.equal(invalid.status, 400);
  });
}
