// Paritas mutasi H4/H5: dua scratch DB nyata dengan migrasi SQL yang sama.
// Fastify app.inject (sesi legacy + origin + JSON + X-CSRF-Token) versus
// Route Handler Next (Request -> Response, requireOwner di-stub).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import pg from "pg";
import Fastify, { type FastifyInstance } from "fastify";
import { registerApiErrorHandlers } from "../../../server/src/app.ts";
import { authGuard } from "../../../server/src/modules/shared/core/auth/guard.ts";
import { closeDb } from "../../../server/src/modules/shared/core/db.ts";
import { createSession } from "../../../server/src/modules/shared/core/auth/sessions.ts";
import { registerHandbookRoutes } from "../../../server/src/modules/handbook/routes.ts";
import { POST as postItems } from "../../app/api/handbook/items/route.ts";
import { PATCH as patchItem } from "../../app/api/handbook/items/[id]/route.ts";
import { MAX_JSON_BODY_BYTES } from "../../lib/http/body.ts";

const { Client } = pg;
type PgClient = InstanceType<typeof pg.Client>;

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const FASTIFY_DB_NAME =
  process.env.IT_HANDBOOK_MUTATION_PARITY_DB_FASTIFY?.trim() ||
  "jasasaja_os_handbook_mutation_parity_fastify_test";
const NEXT_DB_NAME =
  process.env.IT_HANDBOOK_MUTATION_PARITY_DB_NEXT?.trim() ||
  "jasasaja_os_handbook_mutation_parity_next_test";
const APP_ORIGIN = "http://localhost:3100";
const OWNER_EMAIL = "owner@example.com";

const CAT_A = "11111111-1111-4111-8111-111111111111";
const CAT_B = "22222222-2222-4222-8222-222222222222";
const ITEM_SEED = "33333333-3333-4333-8333-333333333333";
const VERSION_SEED = "44444444-4444-4444-8444-444444444444";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";
const SEED_CREATED = "2026-01-01T00:00:00.000Z";
const SEED_UPDATED = "2026-01-02T00:00:00.000Z";
const ATOMICITY_SENTINEL = "FORCE_ATOMICITY_FAILURE";

const SEED_CONTENT = {
  purpose: [{ type: "paragraph", text: "Tujuan" }],
  whenToUse: [],
  procedure: [{ type: "paragraph", text: "Langkah" }],
  checklist: [],
  templates: [],
  deliverables: [],
  provenance: { labels: ["JASASAJA Supplement"] },
};

const CONTENT = {
  purpose: [],
  whenToUse: [],
  procedure: [{ type: "paragraph", text: "Prosedur parity" }],
  checklist: [],
  templates: [],
  deliverables: [],
  provenance: { labels: ["Indonesian Explanation"] },
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

type Outcome = { status: number; text: string; body: unknown };
type ItemRow = {
  id: string;
  category_id: string;
  title: string;
  summary: string | null;
  created_at: string;
  updated_at: string;
};
type VersionRow = {
  id: string;
  handbook_item_id: string;
  version: number;
  status: string;
  content_json: unknown;
  change_note: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};
type DbState = {
  categories: Array<Record<string, unknown>>;
  items: ItemRow[];
  versions: VersionRow[];
};

function scratchDbUrl(name: string): string {
  const url = new URL(ADMIN_DB_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const FASTIFY_DB_URL = scratchDbUrl(FASTIFY_DB_NAME);
const NEXT_DB_URL = scratchDbUrl(NEXT_DB_NAME);

async function withClient<T>(url: string, fn: (client: PgClient) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

async function canConnect(): Promise<boolean> {
  try {
    return await withClient(ADMIN_DB_URL, async (client) => {
      await client.query("SELECT 1");
      return true;
    });
  } catch {
    return false;
  }
}

async function adminQuery(sql: string, params?: unknown[]): Promise<void> {
  await withClient(ADMIN_DB_URL, async (client) => {
    await client.query(sql, params);
  });
}

async function recreateDb(name: string): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [name],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${name}"`);
  await adminQuery(`CREATE DATABASE "${name}"`);
}

async function dropDb(name: string): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [name],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${name}"`);
}

async function applyMigrations(url: string): Promise<void> {
  const migrationsDir = path.resolve(process.cwd(), "server/src/db/migrations");
  const files = fs.readdirSync(migrationsDir).filter((file) => file.endsWith(".sql")).sort();
  await withClient(url, async (client) => {
    for (const file of files) {
      const raw = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      for (const statement of raw
        .split("--> statement-breakpoint")
        .map((part) => part.trim())
        .filter(Boolean)) {
        await client.query(statement);
      }
    }
  });
}

async function resetAndSeed(url: string): Promise<void> {
  await withClient(url, async (client) => {
    await client.query(
      `TRUNCATE handbook_item_versions, handbook_items, handbook_categories RESTART IDENTITY CASCADE`,
    );
    await client.query(
      `INSERT INTO handbook_categories (id, name, description, sort_order, created_at, updated_at)
       VALUES ($1, 'Cat A', 'seed', 1, $3, $4), ($2, 'Cat B', 'seed', 2, $3, $4)`,
      [CAT_A, CAT_B, SEED_CREATED, SEED_UPDATED],
    );
    await client.query(
      `INSERT INTO handbook_items (id, category_id, title, summary, created_at, updated_at)
       VALUES ($1, $2, 'Seeded Item', 'Seeded summary', $3, $4)`,
      [ITEM_SEED, CAT_A, SEED_CREATED, SEED_UPDATED],
    );
    await client.query(
      `INSERT INTO handbook_item_versions
        (id, handbook_item_id, version, status, content_json, change_note, approved_at, created_at, updated_at)
       VALUES ($1, $2, 1, 'Draft', $3::jsonb, null, null, $4, $5)`,
      [VERSION_SEED, ITEM_SEED, JSON.stringify(SEED_CONTENT), SEED_CREATED, SEED_UPDATED],
    );
  });
}

async function addAtomicityGuard(url: string): Promise<void> {
  await withClient(url, async (client) => {
    await client.query(
      `ALTER TABLE handbook_item_versions ADD CONSTRAINT parity_atomicity_guard
       CHECK (change_note IS DISTINCT FROM '${ATOMICITY_SENTINEL}')`,
    );
  });
}

async function readState(url: string): Promise<DbState> {
  return withClient(url, async (client) => {
    const categories = await client.query(
      `SELECT id, name, description, sort_order, created_at, updated_at FROM handbook_categories ORDER BY sort_order, id`,
    );
    const items = await client.query(
      `SELECT id, category_id, title, summary, created_at, updated_at FROM handbook_items ORDER BY created_at, id`,
    );
    const versions = await client.query(
      `SELECT id, handbook_item_id, version, status, content_json, change_note, approved_at, created_at, updated_at
       FROM handbook_item_versions ORDER BY version, id`,
    );
    return JSON.parse(JSON.stringify({
      categories: categories.rows,
      items: items.rows,
      versions: versions.rows,
    })) as DbState;
  });
}

// Hanya UUID/timestamp yang dibuat server yang diganti. categoryId berasal dari
// input dan tidak diganti; handbookItemId adalah UUID item hasil create sehingga
// ikut marker `id` agar pasangan data.id <-> initialVersion.handbookItemId tetap terbaca.
function normalize(text: string): { body: unknown; text: string } {
  const body = JSON.parse(text, (key: string, value: unknown) => {
    if (key === "id" || key === "handbookItemId") {
      assert.equal(typeof value, "string", `${key} must be a UUID string`);
      assert.match(value as string, UUID_RE, `${key} must be a UUID`);
      return "<id>";
    }
    if (key === "createdAt" || key === "updatedAt") {
      assert.equal(typeof value, "string", `${key} must be an ISO timestamp`);
      assert.match(value as string, ISO_RE, `${key} must be an ISO timestamp`);
      return "<timestamp>";
    }
    if (key === "approvedAt") {
      if (value === null) return "<approvedAt:null>";
      assert.equal(typeof value, "string", "approvedAt must be null or ISO timestamp");
      assert.match(value as string, ISO_RE, "approvedAt must be an ISO timestamp");
      return "<approvedAt>";
    }
    return value;
  });
  return { body, text: JSON.stringify(body) };
}

function assertBaselineState(state: DbState): void {
  assert.equal(state.categories.length, 2);
  assert.equal(state.items.length, 1);
  assert.equal(state.versions.length, 1);
  const item = state.items[0];
  assert.ok(item);
  assert.equal(item.id, ITEM_SEED);
  assert.equal(item.category_id, CAT_A);
  assert.equal(item.title, "Seeded Item");
  assert.equal(item.summary, "Seeded summary");
  // Kolom created_at/updated_at adalah timestamp WITHOUT time zone: nilai
  // wall-clock seed bergantung pada TimeZone sesi Postgres. Yang diuji di sini
  // adalah bentuk ISO dan keterurutan; paritas lintas sisi memakai equality
  // penuh state DB (lihat `baselineAndEqual`).
  assert.match(item.created_at, ISO_RE);
  assert.match(item.updated_at, ISO_RE);
  assert.ok(Date.parse(item.updated_at) > Date.parse(item.created_at));
  const version = state.versions[0];
  assert.ok(version);
  assert.equal(version.handbook_item_id, ITEM_SEED);
  assert.equal(version.version, 1);
  assert.equal(version.status, "Draft");
  assert.deepEqual(version.content_json, SEED_CONTENT);
  assert.equal(version.change_note, null);
  assert.equal(version.approved_at, null);
}

function assertCreatedState(state: DbState, expected: { title: string; summary: string }): void {
  assert.equal(state.categories.length, 2);
  assert.equal(state.items.length, 2);
  assert.equal(state.versions.length, 2);
  const seeded = state.items.find((row) => row.id === ITEM_SEED);
  assert.ok(seeded);
  assert.equal(seeded.title, "Seeded Item");
  const created = state.items.find((row) => row.id !== ITEM_SEED);
  assert.ok(created);
  assert.equal(created.category_id, CAT_A);
  assert.equal(created.title, expected.title);
  assert.equal(created.summary, expected.summary);
  const version = state.versions.find((row) => row.handbook_item_id === created.id);
  assert.ok(version);
  assert.equal(version.version, 1);
  assert.equal(version.status, "Draft");
  assert.deepEqual(version.content_json, CONTENT);
  assert.equal(version.change_note, "created");
}

function assertPatchedState(state: DbState): void {
  assert.equal(state.categories.length, 2);
  assert.equal(state.items.length, 1);
  assert.equal(state.versions.length, 1);
  const item = state.items[0];
  assert.ok(item);
  assert.equal(item.id, ITEM_SEED);
  assert.equal(item.category_id, CAT_B);
  assert.equal(item.title, "Updated Item");
  assert.equal(item.summary, "Updated summary");
  assert.ok(Date.parse(item.updated_at) > Date.parse(SEED_UPDATED));
  const version = state.versions[0];
  assert.ok(version);
  assert.equal(version.handbook_item_id, ITEM_SEED);
  assert.equal(version.version, 1);
  assert.equal(version.status, "Draft");
  assert.deepEqual(version.content_json, SEED_CONTENT);
  assert.equal(version.change_note, null);
  assert.equal(version.approved_at, null);
}

const dbReady = await canConnect();

if (!dbReady) {
  test("handbook mutation parity (scratch DB) - skipped (postgres unavailable)", {
    skip: "postgres unavailable at IT_ADMIN_DATABASE_URL/DATABASE_URL/default",
  }, () => {});
} else {
  let app: FastifyInstance;
  let cookie = "";
  let csrfToken = "";
  let activeDbUrl: string | undefined;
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
  const deviations: Array<{ case: string; fastify: number; next: number; status: string }> = [];

  async function useDb(url: string): Promise<void> {
    if (activeDbUrl === url) return;
    process.env.DATABASE_URL = url;
    await closeDb();
    activeDbUrl = url;
  }

  before(async () => {
    for (const key of envKeys) savedEnv[key] = process.env[key];
    process.env.APP_BASE_URL = APP_ORIGIN;
    process.env.SESSION_COOKIE_NAME = "jasasaja_session";
    process.env.SESSION_COOKIE_SECURE = "false";
    process.env.ALLOWED_ORIGINS = APP_ORIGIN;
    process.env.BETTER_AUTH_URL = APP_ORIGIN;
    // Nilai PALSU, hanya untuk pembaca env; bukan secret produksi.
    process.env.BETTER_AUTH_SECRET = "test-only-secret-0123456789abcdef0123456789";
    process.env.GOOGLE_CLIENT_ID = "test-client";
    process.env.GOOGLE_CLIENT_SECRET = "test-client-secret";
    process.env.OWNER_EMAILS = OWNER_EMAIL;

    await closeDb();
    activeDbUrl = undefined;
    for (const url of [FASTIFY_DB_URL, NEXT_DB_URL]) {
      const name = url === FASTIFY_DB_URL ? FASTIFY_DB_NAME : NEXT_DB_NAME;
      await recreateDb(name);
      await applyMigrations(url);
      await addAtomicityGuard(url);
      await resetAndSeed(url);
    }

    await useDb(FASTIFY_DB_URL);
    app = Fastify();
    app.addHook("preHandler", authGuard);
    registerHandbookRoutes(app);
    registerApiErrorHandlers(app);
    await app.ready();

    const session = await createSession({ ownerSubject: "mutation-parity-owner", ownerEmail: OWNER_EMAIL });
    cookie = `${process.env.SESSION_COOKIE_NAME}=${session.sessionToken}`;
    csrfToken = session.csrfToken;

    globalForAuth.__jasasajaAuth = {
      api: {
        getSession: async () => ({
          user: { id: "next-owner", email: OWNER_EMAIL, name: "Owner" },
          session: { id: "next-session" },
        }),
      },
    };
  });

  after(async () => {
    if (app) await app.close();
    await closeDb();
    await dropDb(FASTIFY_DB_NAME).catch(() => {});
    await dropDb(NEXT_DB_NAME).catch(() => {});
    for (const key of envKeys) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    if (originalAuth === undefined) delete globalForAuth.__jasasajaAuth;
    else globalForAuth.__jasasajaAuth = originalAuth;
    console.log(`HANDBOOK_MUTATION_PARITY_TZ ${process.env.TZ ?? "system"}`);
    console.log(`HANDBOOK_MUTATION_CASES ${JSON.stringify(outcomes)}`);
    console.log(`HANDBOOK_MUTATION_DEVIATIONS ${JSON.stringify(deviations)}`);
  });

  async function fastifyMutate(
    method: "POST" | "PATCH",
    urlPath: string,
    body: unknown,
  ): Promise<Outcome> {
    const response = await app.inject({
      method,
      url: urlPath,
      headers: {
        cookie,
        origin: APP_ORIGIN,
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
      },
      payload: JSON.stringify(body),
    });
    return { status: response.statusCode, text: response.body, body: response.json() };
  }

  async function nextMutate(
    method: "POST" | "PATCH",
    urlPath: string,
    body: unknown,
    id?: string,
  ): Promise<Outcome> {
    const request = new Request(`http://localhost:3100${urlPath}`, {
      method,
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const response = method === "POST" ? await postItems(request) : await patchItem(request, {
      params: Promise.resolve({ id: id ?? "" }),
    });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) };
  }

  type Verify = (fastify: Outcome, fastifyState: DbState, nextState: DbState) => void;

  const baselineAndEqual: Verify = (_outcome, fastifyState, nextState) => {
    assertBaselineState(fastifyState);
    assert.equal(JSON.stringify(nextState), JSON.stringify(fastifyState), "DB state must match");
  };

  async function parity(
    name: string,
    method: "POST" | "PATCH",
    urlPath: string,
    body: unknown,
    verify: Verify = baselineAndEqual,
    id?: string,
  ): Promise<Outcome> {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);

    await useDb(FASTIFY_DB_URL);
    const fastify = await fastifyMutate(method, urlPath, body);
    await useDb(NEXT_DB_URL);
    const next = await nextMutate(method, urlPath, body, id);

    assert.equal(next.status, fastify.status, `${name}: status`);
    const fastifyNormalized = normalize(fastify.text);
    const nextNormalized = normalize(next.text);
    assert.deepEqual(nextNormalized.body, fastifyNormalized.body, `${name}: normalized body`);
    assert.equal(nextNormalized.text, fastifyNormalized.text, `${name}: raw JSON after marker replacement`);

    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    verify(fastify, fastifyState, nextState);
    outcomes.push({ case: name, status: fastify.status, bytes: fastify.text.length });
    return fastify;
  }

  function createBody(overrides: Record<string, unknown> = {}) {
    return {
      categoryId: CAT_A,
      title: "Parity Item",
      summary: "Parity summary",
      contentJson: CONTENT,
      changeNote: "created",
      ...overrides,
    };
  }

  test("POST sukses: 201, Draft v1, dan keadaan DB identik", { timeout: 180000 }, async () => {
    const expected = { title: "Parity Item", summary: "Parity summary" };
    const result = await parity("post/success", "POST", "/api/handbook/items", createBody(), (outcome, fastifyState, nextState) => {
      assert.equal(outcome.status, 201);
      assertCreatedState(fastifyState, expected);
      assertCreatedState(nextState, expected);
      const data = (normalize(outcome.text).body as { data: { initialVersion: { version: number; status: string } } }).data;
      assert.equal(data.initialVersion.version, 1);
      assert.equal(data.initialVersion.status, "Draft");
    });
    assert.equal(result.status, 201);
  });

  test("POST kategori tak ada: 404 tanpa baris baru", { timeout: 180000 }, async () => {
    const result = await parity(
      "post/category-missing",
      "POST",
      "/api/handbook/items",
      createBody({ categoryId: MISSING_UUID }),
    );
    assert.equal(result.status, 404);
  });

  test("POST contentJson salah bentuk: 400 tanpa baris baru", { timeout: 180000 }, async () => {
    const result = await parity(
      "post/content-invalid",
      "POST",
      "/api/handbook/items",
      createBody({ contentJson: { purpose: [] } }),
    );
    assert.equal(result.status, 400);
  });

  test("POST judul kosong dan terlalu panjang: 400", { timeout: 180000 }, async () => {
    const empty = await parity(
      "post/title-empty",
      "POST",
      "/api/handbook/items",
      createBody({ title: "  " }),
    );
    const long = await parity(
      "post/title-long",
      "POST",
      "/api/handbook/items",
      createBody({ title: "x".repeat(201) }),
    );
    assert.equal(empty.status, 400);
    assert.equal(long.status, 400);
  });

  test("POST kunci tak dikenal: 400 tanpa baris baru", { timeout: 180000 }, async () => {
    const result = await parity(
      "post/unknown-key",
      "POST",
      "/api/handbook/items",
      createBody({ unexpected: 1 }),
    );
    assert.equal(result.status, 400);
  });

  test("PATCH sukses: metadata berubah, versi tetap Draft v1", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/success",
      "PATCH",
      `/api/handbook/items/${ITEM_SEED}`,
      { title: "Updated Item", summary: "Updated summary", categoryId: CAT_B },
      (outcome, fastifyState, nextState) => {
        assert.equal(outcome.status, 200);
        assertPatchedState(fastifyState);
        assertPatchedState(nextState);
      },
      ITEM_SEED,
    );
    assert.equal(result.status, 200);
  });

  test("PATCH item tak ada: 404 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/item-missing",
      "PATCH",
      `/api/handbook/items/${MISSING_UUID}`,
      { title: "Updated Item" },
      baselineAndEqual,
      MISSING_UUID,
    );
    assert.equal(result.status, 404);
  });

  test("PATCH categoryId tak ada: 404 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/category-missing",
      "PATCH",
      `/api/handbook/items/${ITEM_SEED}`,
      { categoryId: MISSING_UUID },
      baselineAndEqual,
      ITEM_SEED,
    );
    assert.equal(result.status, 404);
  });

  test("PATCH contentJson ditolak: 400 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/content-rejected",
      "PATCH",
      `/api/handbook/items/${ITEM_SEED}`,
      { contentJson: CONTENT },
      baselineAndEqual,
      ITEM_SEED,
    );
    assert.equal(result.status, 400);
  });

  test("PATCH body kosong: 400 custom tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/empty-body",
      "PATCH",
      `/api/handbook/items/${ITEM_SEED}`,
      {},
      baselineAndEqual,
      ITEM_SEED,
    );
    assert.equal(result.status, 400);
  });

  test("PATCH uuid invalid: 400 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch/invalid-uuid",
      "PATCH",
      "/api/handbook/items/bukan-uuid",
      { title: "Updated Item" },
      baselineAndEqual,
      "bukan-uuid",
    );
    assert.equal(result.status, 400);
  });

  test("create rollback: kegagalan INSERT versi tidak menyisakan item yatim", { timeout: 180000 }, async () => {
    // Constraint hanya ada di scratch DB, bukan di schema/migrasi sumber.
    const result = await parity(
      "post/atomicity-forced",
      "POST",
      "/api/handbook/items",
      createBody({ changeNote: ATOMICITY_SENTINEL }),
    );
    assert.equal(result.status, 500);
  });

  test("penyimpangan disetujui: non-JSON Fastify 400 vs Next 415", { timeout: 180000 }, async () => {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    await useDb(FASTIFY_DB_URL);
    const fastify = await app.inject({
      method: "POST",
      url: "/api/handbook/items",
      headers: { cookie, origin: APP_ORIGIN, "content-type": "text/plain" },
      payload: "{}",
    });
    await useDb(NEXT_DB_URL);
    const next = await postItems(new Request("http://localhost:3100/api/handbook/items", {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "text/plain" },
      body: "{}",
    }));
    assert.equal(fastify.statusCode, 400);
    assert.equal(next.status, 415);
    deviations.push({ case: "transport/non-json", fastify: 400, next: 415, status: "approved deviation" });
    baselineAndEqual({ status: 400, text: "", body: {} }, await readState(FASTIFY_DB_URL), await readState(NEXT_DB_URL));
  });

  test("penyimpangan disetujui: JSON rusak/kosong 400 dan body besar 413", { timeout: 180000 }, async () => {
    const rawCases = [
      { case: "transport/empty-json", fastifyPayload: "", nextBody: undefined, nextStatus: 400 },
      { case: "transport/malformed-json", fastifyPayload: "{", nextBody: "{", nextStatus: 400 },
      {
        case: "transport/oversized-json",
        fastifyPayload: "a".repeat(MAX_JSON_BODY_BYTES + 1),
        nextBody: "a".repeat(MAX_JSON_BODY_BYTES + 1),
        nextStatus: 413,
      },
    ];

    for (const rawCase of rawCases) {
      await resetAndSeed(FASTIFY_DB_URL);
      await resetAndSeed(NEXT_DB_URL);
      await useDb(FASTIFY_DB_URL);
      const fastify = await app.inject({
        method: "POST",
        url: "/api/handbook/items",
        headers: { cookie, origin: APP_ORIGIN, "content-type": "application/json" },
        payload: rawCase.fastifyPayload,
      });
      await useDb(NEXT_DB_URL);
      const next = await postItems(new Request("http://localhost:3100/api/handbook/items", {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        ...(rawCase.nextBody === undefined ? {} : { body: rawCase.nextBody }),
      }));

      assert.equal(fastify.statusCode, 500, `${rawCase.case}: Fastify status`);
      assert.equal(next.status, rawCase.nextStatus, `${rawCase.case}: Next status`);
      deviations.push({
        case: rawCase.case,
        fastify: 500,
        next: rawCase.nextStatus,
        status: "approved deviation",
      });
      baselineAndEqual(
        { status: 500, text: "", body: {} },
        await readState(FASTIFY_DB_URL),
        await readState(NEXT_DB_URL),
      );
    }
  });
}
