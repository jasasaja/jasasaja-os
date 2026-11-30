// Paritas H7/H8 (POST versions / POST approve): dua scratch DB nyata dari
// migrasi SQL yang sama. Fastify app.inject versus Route Handler Next dengan
// requireOwner di-stub. Concurrency memakai dua request bersamaan yang
// mendapat koneksi berbeda dari pool yang sama.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test, { after, before } from "node:test";
import pg from "pg";
import Fastify, { type FastifyInstance } from "fastify";
import { registerApiErrorHandlers } from "../../../server/src/app.ts";
import { authGuard } from "../../../server/src/modules/shared/core/auth/guard.ts";
import { closeDb, getDb } from "../../../server/src/modules/shared/core/db.ts";
import { createSession } from "../../../server/src/modules/shared/core/auth/sessions.ts";
import { registerHandbookRoutes } from "../../../server/src/modules/handbook/routes.ts";
import { POST as postItems } from "../../app/api/handbook/items/route.ts";
import { GET as getItem } from "../../app/api/handbook/items/[id]/route.ts";
import { POST as postVersions } from "../../app/api/handbook/items/[id]/versions/route.ts";
import { POST as postApprove } from "../../app/api/handbook/items/[id]/approve/route.ts";

const { Client } = pg;
type PgClient = InstanceType<typeof pg.Client>;

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const FASTIFY_DB_NAME =
  process.env.IT_HANDBOOK_VERSIONING_PARITY_DB_FASTIFY?.trim() ||
  "jasasaja_os_handbook_versioning_parity_fastify_test";
const NEXT_DB_NAME =
  process.env.IT_HANDBOOK_VERSIONING_PARITY_DB_NEXT?.trim() ||
  "jasasaja_os_handbook_versioning_parity_next_test";
const APP_ORIGIN = "http://localhost:3100";
const OWNER_EMAIL = "owner@example.com";
const ITERATIONS = 20;

const CAT_A = "11111111-1111-4111-8111-111111111111";
const CAT_B = "22222222-2222-4222-8222-222222222222";
const MAIN_ITEM = "33333333-3333-4333-8333-333333333333";
const OTHER_ITEM = "55555555-5555-4555-8555-555555555555";
const VERSION_APPROVED = "44444444-4444-4444-8444-444444444444";
const VERSION_DRAFT = "66666666-6666-4666-8666-666666666666";
const VERSION_DEPRECATED = "77777777-7777-4777-8777-777777777777";
const OTHER_VERSION = "88888888-8888-4888-8888-888888888888";
const DRAFT_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DRAFT_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";
const ATOMICITY_SENTINEL = "FORCE_VERSIONING_ATOMICITY_FAILURE";

const SEED_UPDATED = "2026-01-02T00:00:00.000Z";
const SEED_APPROVED = "2026-01-03T00:00:00.000Z";
const SEED_UPDATED_SQL = `'${SEED_UPDATED}'::timestamptz`;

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
  procedure: [{ type: "paragraph", text: "Prosedur versi" }],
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

async function addAtomicityGuard(url: string): Promise<void> {
  await withClient(url, async (client) => {
    await client.query(
      `ALTER TABLE handbook_item_versions ADD CONSTRAINT versioning_atomicity_guard
       CHECK (change_note IS DISTINCT FROM '${ATOMICITY_SENTINEL}')`,
    );
    // H8: gagalkan UPDATE target Approved yang dipaksa, setelah deprecate lama.
    // Flag dinonaktifkan oleh resetAndSeed dan hanya dinyalakan tes atomisitas.
    await client.query(
      `CREATE TABLE IF NOT EXISTS versioning_approve_guard (enabled boolean NOT NULL DEFAULT false)`,
    );
    await client.query(
      `INSERT INTO versioning_approve_guard (enabled)
       SELECT false WHERE NOT EXISTS (SELECT 1 FROM versioning_approve_guard)`,
    );
    await client.query(
      `CREATE FUNCTION versioning_approve_guard_fn() RETURNS trigger AS $$
       DECLARE guard_enabled boolean;
       BEGIN
         SELECT enabled INTO guard_enabled FROM versioning_approve_guard LIMIT 1;
         IF guard_enabled AND NEW.id = '${DRAFT_A}' AND NEW.status = 'Approved' THEN
           RAISE EXCEPTION 'forced approve failure';
         END IF;
         RETURN NEW;
       END; $$ LANGUAGE plpgsql`,
    );
    await client.query(
      `CREATE TRIGGER versioning_approve_guard BEFORE UPDATE ON handbook_item_versions
       FOR EACH ROW EXECUTE FUNCTION versioning_approve_guard_fn()`,
    );
  });
}

async function resetAndSeed(url: string, concurrency = false): Promise<void> {
  await withClient(url, async (client) => {
    await client.query(
      `TRUNCATE handbook_item_versions, handbook_items, handbook_categories RESTART IDENTITY CASCADE`,
    );
    await client.query(`UPDATE versioning_approve_guard SET enabled = false`);
    await client.query(
      `INSERT INTO handbook_categories (id, name, description, sort_order, created_at, updated_at)
       VALUES ($1, 'Cat A', 'seed', 1, ${SEED_UPDATED_SQL}, ${SEED_UPDATED_SQL}), ($2, 'Cat B', 'seed', 2, ${SEED_UPDATED_SQL}, ${SEED_UPDATED_SQL})`,
      [CAT_A, CAT_B],
    );
    await client.query(
      `INSERT INTO handbook_items (id, category_id, title, summary, created_at, updated_at)
       VALUES ($1, $2, 'Main Item', 'Main summary', ${SEED_UPDATED_SQL}, ${SEED_UPDATED_SQL}), ($3, $2, 'Other Item', 'Other summary', ${SEED_UPDATED_SQL}, ${SEED_UPDATED_SQL})`,
      [MAIN_ITEM, CAT_A, OTHER_ITEM],
    );

    const rows: Array<[string, string, number, string, string, string | null, string | null]> = [
      [VERSION_APPROVED, MAIN_ITEM, 1, "Approved", JSON.stringify(SEED_CONTENT), "standar lama", SEED_APPROVED],
      [OTHER_VERSION, OTHER_ITEM, 1, "Draft", JSON.stringify(SEED_CONTENT), null, null],
    ];
    if (concurrency) {
      rows.push([DRAFT_A, MAIN_ITEM, 2, "Draft", JSON.stringify(CONTENT), "draft A", null]);
      rows.push([DRAFT_B, MAIN_ITEM, 3, "Draft", JSON.stringify(CONTENT), "draft B", null]);
    } else {
      rows.push([VERSION_DRAFT, MAIN_ITEM, 2, "Draft", JSON.stringify(CONTENT), "draft target", null]);
      rows.push([VERSION_DEPRECATED, MAIN_ITEM, 3, "Deprecated", JSON.stringify(CONTENT), "draft lama", SEED_APPROVED]);
    }
    for (const row of rows) {
      await client.query(
        `INSERT INTO handbook_item_versions
          (id, handbook_item_id, version, status, content_json, change_note, approved_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::timestamptz, ${SEED_UPDATED_SQL}, ${SEED_UPDATED_SQL})`,
        row,
      );
    }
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
       FROM handbook_item_versions ORDER BY handbook_item_id, version`,
    );
    return JSON.parse(JSON.stringify({
      categories: categories.rows,
      items: items.rows,
      versions: versions.rows,
    })) as DbState;
  });
}

// Hanya enam field yang dinormalisasi, dan hanya setelah bentuknya dicek.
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

function timestamp(value: string): string {
  assert.equal(typeof value, "string", "timestamp must be an ISO string");
  assert.match(value, ISO_RE, "timestamp must be an ISO timestamp");
  return "<timestamp>";
}

function stateSignature(state: DbState) {
  const knownIds = new Set([
    MAIN_ITEM, OTHER_ITEM, VERSION_APPROVED, VERSION_DRAFT, VERSION_DEPRECATED,
    OTHER_VERSION, DRAFT_A, DRAFT_B,
  ]);
  const mapId = (value: string) => {
    assert.match(value, UUID_RE, "db id must be a UUID");
    return knownIds.has(value) ? value : "<generated>";
  };
  return {
    categories: state.categories.map((row) => ({ ...row })),
    items: state.items
      .map((row) => ({
        ...row,
        id: mapId(row.id),
        category_id: mapId(row.category_id),
        created_at: timestamp(row.created_at),
        updated_at: timestamp(row.updated_at),
      }))
      .sort((left, right) => left.id.localeCompare(right.id)),
    versions: state.versions
      .map((row) => ({
        ...row,
        id: knownIds.has(row.id) ? row.id : `<generated-version:${mapId(row.handbook_item_id)}:${row.version}>`,
        handbook_item_id: mapId(row.handbook_item_id),
        approved_at: row.approved_at === null ? "<null>" : timestamp(row.approved_at),
        created_at: timestamp(row.created_at),
        updated_at: timestamp(row.updated_at),
      }))
      .sort((left, right) =>
        left.handbook_item_id.localeCompare(right.handbook_item_id) || left.version - right.version),
  };
}

function assertSameState(fastifyState: DbState, nextState: DbState, label: string): void {
  assert.deepEqual(stateSignature(nextState), stateSignature(fastifyState), `${label}: DB state`);
}

function mainVersions(state: DbState): VersionRow[] {
  return state.versions
    .filter((row) => row.handbook_item_id === MAIN_ITEM)
    .sort((left, right) => left.version - right.version);
}

function assertVersions(
  state: DbState,
  versions: number[],
  statuses: string[],
  label: string,
): void {
  const rows = mainVersions(state);
  assert.deepEqual(rows.map((row) => row.version), versions, `${label}: version numbers`);
  assert.deepEqual(rows.map((row) => row.status).sort(), [...statuses].sort(), `${label}: statuses`);
}

function itemUpdated(state: DbState): void {
  const item = state.items.find((row) => row.id === MAIN_ITEM);
  assert.ok(item, "main item must exist");
  assert.ok(Date.parse(item.updated_at) > Date.parse(SEED_UPDATED), "item.updated_at must advance");
}

const dbReady = await canConnect();

if (!dbReady) {
  test("handbook versioning parity (scratch DB) - skipped (postgres unavailable)", {
    skip: "postgres unavailable at IT_ADMIN_DATABASE_URL/DATABASE_URL/default",
  }, () => {});
} else {
  let app: FastifyInstance;
  let cookie = "";
  let csrfToken = "";
  let activeDbUrl: string | undefined;
  const envKeys = [
    "DATABASE_URL", "APP_BASE_URL", "SESSION_COOKIE_NAME", "SESSION_COOKIE_SECURE",
    "ALLOWED_ORIGINS", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET", "OWNER_EMAILS",
  ] as const;
  const savedEnv: Record<string, string | undefined> = {};
  const globalForAuth = globalThis as typeof globalThis & { __jasasajaAuth?: unknown };
  const originalAuth = globalForAuth.__jasasajaAuth;
  const outcomes: Array<{ case: string; status: number; bytes: number }> = [];
  const deviations: Array<{ case: string; fastify: number; next: number; status: string }> = [];
  const concurrency: Record<string, unknown> = {};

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

    const session = await createSession({ ownerSubject: "versioning-parity-owner", ownerEmail: OWNER_EMAIL });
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
    console.log(`HANDBOOK_VERSIONING_PARITY_TZ ${process.env.TZ ?? "system"}`);
    console.log(`HANDBOOK_VERSIONING_CASES ${JSON.stringify(outcomes)}`);
    console.log(`HANDBOOK_VERSIONING_DEVIATIONS ${JSON.stringify(deviations)}`);
    console.log(`HANDBOOK_VERSIONING_CONCURRENCY ${JSON.stringify(concurrency)}`);
  });

  type Verify = (fastify: Outcome, fastifyState: DbState, nextState: DbState) => void;
  const stateAndEqual: Verify = (_outcome, fastifyState, nextState) => assertSameState(fastifyState, nextState, "sequential");

  function readOutcome(response: Response): Promise<Outcome> {
    return response.text().then((text) => ({ status: response.status, text, body: JSON.parse(text) }));
  }

  async function fastifyMutate(method: "POST" | "PATCH" | "GET", urlPath: string, body?: unknown): Promise<Outcome> {
    const response = await app.inject({
      method,
      url: urlPath,
      headers: {
        cookie,
        origin: APP_ORIGIN,
        "content-type": "application/json",
        "x-csrf-token": csrfToken,
      },
      ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
    });
    return { status: response.statusCode, text: response.body, body: response.json() };
  }

  function nextRequest(urlPath: string, body?: unknown): Request {
    return new Request(`http://localhost:3100${urlPath}`, {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  function params(id: string) {
    return { params: Promise.resolve({ id }) };
  }

  async function parity(
    name: string,
    method: "POST" | "GET",
    urlPath: string,
    body: unknown,
    verify: Verify = stateAndEqual,
    targetId = MAIN_ITEM,
  ): Promise<Outcome> {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    await useDb(FASTIFY_DB_URL);
    const fastify = method === "POST"
      ? await fastifyMutate("POST", urlPath, body)
      : await fastifyMutate("GET", urlPath);
    await useDb(NEXT_DB_URL);
    const next = method === "POST"
      ? await readOutcome(await postVersionsOrApprove(urlPath, targetId, body))
      : await readOutcome(await getItem(nextRequest(urlPath), params(targetId)));

    assert.equal(next.status, fastify.status, `${name}: status`);
    assert.deepEqual(normalize(next.text).body, normalize(fastify.text).body, `${name}: normalized body`);
    assert.equal(normalize(next.text).text, normalize(fastify.text).text, `${name}: raw JSON after marker replacement`);

    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    verify(fastify, fastifyState, nextState);
    outcomes.push({ case: name, status: fastify.status, bytes: fastify.text.length });
    return fastify;
  }

  async function postVersionsOrApprove(urlPath: string, id: string, body: unknown): Promise<Response> {
    if (urlPath.endsWith("/versions")) return postVersions(nextRequest(urlPath, body), params(id));
    return postApprove(nextRequest(urlPath, body), params(id));
  }

  const versionsPath = `/api/handbook/items/${MAIN_ITEM}/versions`;
  const approvePath = `/api/handbook/items/${MAIN_ITEM}/approve`;
  const otherApprovePath = `/api/handbook/items/${OTHER_ITEM}/approve`;
  const createVersionBody = { contentJson: CONTENT, changeNote: "versi baru" };
  const approveBody = (versionId: string) => ({ versionId });

  test("H7 sukses: N+1 Draft dan updatedAt item berubah", { timeout: 180000 }, async () => {
    const result = await parity("versions/success", "POST", versionsPath, createVersionBody, (outcome, fastifyState, nextState) => {
      assert.equal(outcome.status, 201);
      assertSameState(fastifyState, nextState, "versions/success");
      for (const state of [fastifyState, nextState]) {
        assertVersions(state, [1, 2, 3, 4], ["Approved", "Draft", "Deprecated", "Draft"], "versions/success");
        itemUpdated(state);
      }
    });
    assert.equal(result.status, 201);
    const returned = (normalize(result.text).body as { data: { version: number; status: string } }).data;
    assert.equal(returned.version, 4);
    assert.equal(returned.status, "Draft");
  });

  test("H7 item tak ada: 404 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "versions/item-missing", "POST",
      `/api/handbook/items/${MISSING_UUID}/versions`, createVersionBody,
      (outcome, fastifyState, nextState) => {
        assert.equal(outcome.status, 404);
        assertSameState(fastifyState, nextState, "versions/item-missing");
      },
      MISSING_UUID,
    );
    assert.equal(result.status, 404);
  });

  test("H8 sukses: Draft -> Approved, standar lama -> Deprecated", { timeout: 180000 }, async () => {
    const result = await parity("approve/success", "POST", approvePath, approveBody(VERSION_DRAFT), (outcome, fastifyState, nextState) => {
      assert.equal(outcome.status, 200);
      assertSameState(fastifyState, nextState, "approve/success");
      for (const state of [fastifyState, nextState]) {
        assertVersions(state, [1, 2, 3], ["Deprecated", "Approved", "Deprecated"], "approve/success");
        assert.equal(mainVersions(state).filter((row) => row.status === "Approved").length, 1);
        itemUpdated(state);
      }
    });
    assert.equal(result.status, 200);
    const returned = (JSON.parse(result.text) as { data: { status: string; approvedAt: string } }).data;
    assert.equal(returned.status, "Approved");
    assert.match(returned.approvedAt, ISO_RE);
  });

  test("H8 target Approved -> 409 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity("approve/already-approved", "POST", approvePath, approveBody(VERSION_APPROVED), (outcome, fastifyState, nextState) => {
      assert.equal(outcome.status, 409);
      assertSameState(fastifyState, nextState, "approve/already-approved");
      for (const state of [fastifyState, nextState]) {
        assertVersions(state, [1, 2, 3], ["Approved", "Draft", "Deprecated"], "approve/already-approved");
      }
    });
    assert.equal(result.status, 409);
  });

  test("H8 target Deprecated -> 409 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity("approve/already-deprecated", "POST", approvePath, approveBody(VERSION_DEPRECATED), (outcome, fastifyState, nextState) => {
      assert.equal(outcome.status, 409);
      assertSameState(fastifyState, nextState, "approve/already-deprecated");
      for (const state of [fastifyState, nextState]) {
        assertVersions(state, [1, 2, 3], ["Approved", "Draft", "Deprecated"], "approve/already-deprecated");
      }
    });
    assert.equal(result.status, 409);
  });

  test("H8 versi tak ada / milik item lain -> 404 tanpa perubahan", { timeout: 180000 }, async () => {
    for (const [name, versionId] of [
      ["approve/version-missing", MISSING_UUID],
      ["approve/version-other-item", OTHER_VERSION],
    ] as const) {
      const result = await parity(name, "POST", approvePath, approveBody(versionId), (outcome, fastifyState, nextState) => {
        assert.equal(outcome.status, 404);
        assertSameState(fastifyState, nextState, name);
        for (const state of [fastifyState, nextState]) {
          assertVersions(state, [1, 2, 3], ["Approved", "Draft", "Deprecated"], name);
        }
      });
      assert.equal(result.status, 404);
    }
  });

  test("H8 item tanpa Approved sebelumnya -> sukses", { timeout: 180000 }, async () => {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    await useDb(FASTIFY_DB_URL);
    const fastify = await fastifyMutate("POST", otherApprovePath, approveBody(OTHER_VERSION));
    await useDb(NEXT_DB_URL);
    const next = await readOutcome(await postApprove(nextRequest(otherApprovePath, approveBody(OTHER_VERSION)), params(OTHER_ITEM)));
    assert.equal(next.status, fastify.status);
    assert.deepEqual(normalize(next.text).body, normalize(fastify.text).body);
    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    assertSameState(fastifyState, nextState, "approve/no-previous-approved");
    for (const state of [fastifyState, nextState]) {
      const version = state.versions.find((row) => row.id === OTHER_VERSION);
      assert.ok(version);
      assert.equal(version.status, "Approved");
      assert.match(version.approved_at ?? "", ISO_RE);
      assert.equal(mainVersions(state).filter((row) => row.status === "Approved").length, 1);
    }
    outcomes.push({ case: "approve/no-previous-approved", status: fastify.status, bytes: fastify.text.length });
  });

  test("alur gabungan H4 -> H7 -> H8 -> GET detail", { timeout: 180000 }, async () => {
    const createBody = {
      categoryId: CAT_A,
      title: "Item Alur",
      summary: "Ringkasan alur",
      contentJson: CONTENT,
      changeNote: "dibuat",
    };
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);

    await useDb(FASTIFY_DB_URL);
    const fCreated = await fastifyMutate("POST", "/api/handbook/items", createBody);
    const fItemId = (fCreated.body as { data: { id: string } }).data.id;
    const fDraftId = (fCreated.body as { data: { initialVersion: { id: string } } }).data.initialVersion.id;
    const fVersion = await fastifyMutate("POST", `/api/handbook/items/${fItemId}/versions`, createVersionBody);
    const fTargetId = (fVersion.body as { data: { id: string } }).data.id;
    const fApprove = await fastifyMutate("POST", `/api/handbook/items/${fItemId}/approve`, approveBody(fTargetId));
    const fDetail = await fastifyMutate("GET", `/api/handbook/items/${fItemId}`);

    await useDb(NEXT_DB_URL);
    const nCreated = await readOutcome(await postItems(nextRequest("/api/handbook/items", createBody)));
    const nItemId = (nCreated.body as { data: { id: string } }).data.id;
    const nDraftId = (nCreated.body as { data: { initialVersion: { id: string } } }).data.initialVersion.id;
    const nVersion = await readOutcome(await postVersions(nextRequest(`/api/handbook/items/${nItemId}/versions`, createVersionBody), params(nItemId)));
    const nTargetId = (nVersion.body as { data: { id: string } }).data.id;
    const nApprove = await readOutcome(await postApprove(nextRequest(`/api/handbook/items/${nItemId}/approve`, approveBody(nTargetId)), params(nItemId)));
    const nDetail = await readOutcome(await getItem(nextRequest(`/api/handbook/items/${nItemId}`), params(nItemId)));

    assert.equal(nCreated.status, fCreated.status);
    assert.equal(nVersion.status, fVersion.status);
    assert.equal(nApprove.status, fApprove.status);
    assert.equal(nDetail.status, fDetail.status);
    assert.deepEqual(normalize(nDetail.text).body, normalize(fDetail.text).body);

    for (const [side, created, itemId, draftId, targetId, detail] of [
      ["Fastify", fCreated, fItemId, fDraftId, fTargetId, fDetail],
      ["Next", nCreated, nItemId, nDraftId, nTargetId, nDetail],
    ] as const) {
      assert.equal(created.status, 201, `${side}: H4`);
      assert.notEqual(draftId, targetId, `${side}: H7 membuat versi baru`);
      assert.equal((detail.body as { data: { activeVersion: { version: number; status: string } } }).data.activeVersion.version, 2, `${side}: active version`);
      assert.equal((detail.body as { data: { activeVersion: { version: number; status: string } } }).data.activeVersion.status, "Approved", `${side}: active status`);
      assert.equal((detail.body as { data: { activeVersion: { handbookItemId: string } } }).data.activeVersion.handbookItemId, itemId, `${side}: active item`);
    }
    assertSameState(await readState(FASTIFY_DB_URL), await readState(NEXT_DB_URL), "combined-flow");
    outcomes.push({ case: "combined/h4-h7-h8-detail", status: fDetail.status, bytes: fDetail.text.length });
  });

  test("konkurensi: dua POST versions bersamaan, ≥20 iterasi", { timeout: 900000 }, async () => {
    const fastifyStatuses: number[] = [];
    const nextStatuses: number[] = [];
    const fastifySignatures: string[] = [];
    const nextSignatures: string[] = [];
    let maxPoolCount = 0;

    for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
      await resetAndSeed(FASTIFY_DB_URL, true);
      await resetAndSeed(NEXT_DB_URL, true);

      await useDb(FASTIFY_DB_URL);
      const fastify = await Promise.all([
        fastifyMutate("POST", versionsPath, createVersionBody),
        fastifyMutate("POST", versionsPath, createVersionBody),
      ]);
      const fastifyState = await readState(FASTIFY_DB_URL);

      await useDb(NEXT_DB_URL);
      const next = await Promise.all([
        postVersions(nextRequest(versionsPath, createVersionBody), params(MAIN_ITEM)),
        postVersions(nextRequest(versionsPath, createVersionBody), params(MAIN_ITEM)),
      ]);
      const nextResponses = await Promise.all(next.map(readOutcome));
      const nextState = await readState(NEXT_DB_URL);
      maxPoolCount = Math.max(maxPoolCount, getDb().pool.totalCount);

      fastifyStatuses.push(...fastify.map((item) => item.status));
      nextStatuses.push(...nextResponses.map((item) => item.status));
      for (const result of [...fastify, ...nextResponses]) {
        assert.equal(result.status, 201, `concurrent versions must be 201, got ${result.status}`);
      }
      for (const state of [fastifyState, nextState]) {
        const rows = mainVersions(state);
        assert.deepEqual(rows.map((row) => row.version), [1, 2, 3, 4, 5], "versions must be unique and monotonic");
        assert.deepEqual(rows.map((row) => row.status).sort(), ["Approved", "Draft", "Draft", "Draft", "Draft"]);
      }
      fastifySignatures.push(JSON.stringify(stateSignature(fastifyState)));
      nextSignatures.push(JSON.stringify(stateSignature(nextState)));
    }

    assert.deepEqual([...new Set(fastifyStatuses)].sort(), [201]);
    assert.deepEqual([...new Set(nextStatuses)].sort(), [201]);
    assert.deepEqual(nextSignatures.sort(), fastifySignatures.sort(), "concurrent versions invariants must match");
    assert.ok(maxPoolCount >= 2, `two concurrent transactions need separate clients (pool=${maxPoolCount})`);
    concurrency.versions = {
      iterations: ITERATIONS,
      fastifyStatuses: [...new Set(fastifyStatuses)],
      nextStatuses: [...new Set(nextStatuses)],
      versionNumbers: [1, 2, 3, 4, 5],
      maxPoolCount,
      invariant: "exactly one Approved, versions unique/monotonic, no 500",
    };
  });

  test("konkurensi: dua approve untuk Draft berbeda, ≥20 iterasi", { timeout: 900000 }, async () => {
    const fastifyStatuses: number[] = [];
    const nextStatuses: number[] = [];
    const winners = { fastify: { v2: 0, v3: 0 }, next: { v2: 0, v3: 0 } };
    const invariantSets = new Set<string>();

    for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
      await resetAndSeed(FASTIFY_DB_URL, true);
      await resetAndSeed(NEXT_DB_URL, true);

      await useDb(FASTIFY_DB_URL);
      const fastify = await Promise.all([
        fastifyMutate("POST", approvePath, approveBody(DRAFT_A)),
        fastifyMutate("POST", approvePath, approveBody(DRAFT_B)),
      ]);
      const fastifyState = await readState(FASTIFY_DB_URL);

      await useDb(NEXT_DB_URL);
      const next = await Promise.all([
        postApprove(nextRequest(approvePath, approveBody(DRAFT_A)), params(MAIN_ITEM)),
        postApprove(nextRequest(approvePath, approveBody(DRAFT_B)), params(MAIN_ITEM)),
      ]);
      const nextResponses = await Promise.all(next.map(readOutcome));
      const nextState = await readState(NEXT_DB_URL);

      fastifyStatuses.push(...fastify.map((item) => item.status));
      nextStatuses.push(...nextResponses.map((item) => item.status));
      for (const result of [...fastify, ...nextResponses]) {
        assert.equal(result.status, 200, `concurrent approve must be 200, got ${result.status}`);
      }

      for (const [side, state] of [["fastify", fastifyState], ["next", nextState]] as const) {
        const rows = mainVersions(state);
        const approved = rows.filter((row) => row.status === "Approved");
        assert.equal(approved.length, 1, `${side}: exactly one Approved`);
        assert.deepEqual(rows.map((row) => row.status).sort(), ["Approved", "Deprecated", "Deprecated"], `${side}: status set`);
        winners[side][approved[0]?.version === 2 ? "v2" : "v3"] += 1;
        invariantSets.add(JSON.stringify(rows.map((row) => [row.version, row.status])));
      }
      // Pemenang lock bisa berbeda antar sisi; yang harus identik adalah invarian.
      for (const [side, results, state] of [
        ["fastify", fastify, fastifyState],
        ["next", nextResponses, nextState],
      ] as const) {
        const approved = mainVersions(state).find((row) => row.status === "Approved");
        assert.ok(approved, `${side}: approved version exists`);
        const returned = results.map((result) =>
          (JSON.parse(result.text) as { data: { id: string; version: number; status: string } }).data);
        assert.deepEqual(
          returned.map((row) => row.id).sort(),
          [DRAFT_A, DRAFT_B].sort(),
          `${side}: both Draft targets were approved by separate requests`,
        );
        assert.ok(
          returned.some((row) => row.id === approved.id && row.version === approved.version),
          `${side}: final Approved version was returned by one request`,
        );
      }
    }

    assert.deepEqual([...new Set(fastifyStatuses)].sort(), [200]);
    assert.deepEqual([...new Set(nextStatuses)].sort(), [200]);
    assert.ok(invariantSets.size <= 2, "only v2-wins or v3-wins invariants are allowed");
    concurrency.approvals = {
      iterations: ITERATIONS,
      fastifyStatuses: [...new Set(fastifyStatuses)],
      nextStatuses: [...new Set(nextStatuses)],
      winners,
      possibleFinalStatuses: [...invariantSets].sort(),
      invariant: "exactly one Approved; no unique-index violation leaked as 500",
    };
  });

  test("atomisitas H8: kegagalan target tidak meninggalkan standar lama Deprecated", { timeout: 180000 }, async () => {
    for (const url of [FASTIFY_DB_URL, NEXT_DB_URL]) {
      await resetAndSeed(url, true);
      await withClient(url, async (client) => {
        await client.query(`UPDATE versioning_approve_guard SET enabled = true`);
      });
    }

    await useDb(FASTIFY_DB_URL);
    const fastify = await fastifyMutate("POST", approvePath, approveBody(DRAFT_A));
    await useDb(NEXT_DB_URL);
    const next = await readOutcome(await postApprove(nextRequest(approvePath, approveBody(DRAFT_A)), params(MAIN_ITEM)));

    assert.equal(fastify.status, 500);
    assert.equal(next.status, 500);
    assert.equal((next.body as { error: { code: string } }).error.code, "INTERNAL_ERROR");
    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    assertSameState(fastifyState, nextState, "approve/atomicity-forced");
    for (const state of [fastifyState, nextState]) {
      const rows = mainVersions(state);
      assert.deepEqual(rows.map((row) => row.version), [1, 2, 3]);
      assert.deepEqual(rows.map((row) => row.status).sort(), ["Approved", "Draft", "Draft"], "no partial deprecate");
      const target = rows.find((row) => row.id === DRAFT_A);
      assert.ok(target);
      assert.equal(target.status, "Draft");
    }
    outcomes.push({ case: "approve/atomicity-forced", status: fastify.status, bytes: fastify.text.length });
  });

  test("atomisitas H7: INSERT gagal tidak mengubah updatedAt item", { timeout: 180000 }, async () => {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    const fastifyBaseline = await readState(FASTIFY_DB_URL);
    const nextBaseline = await readState(NEXT_DB_URL);
    const forcedBody = { contentJson: CONTENT, changeNote: ATOMICITY_SENTINEL };

    await useDb(FASTIFY_DB_URL);
    const fastify = await fastifyMutate("POST", versionsPath, forcedBody);
    await useDb(NEXT_DB_URL);
    const next = await readOutcome(await postVersions(nextRequest(versionsPath, forcedBody), params(MAIN_ITEM)));

    assert.equal(fastify.status, 500);
    assert.equal(next.status, 500);
    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    assertSameState(fastifyState, nextState, "versions/atomicity-forced");
    for (const [state, baseline] of [[fastifyState, fastifyBaseline], [nextState, nextBaseline]] as const) {
      assert.deepEqual(mainVersions(state).map((row) => row.version), [1, 2, 3]);
      const item = state.items.find((row) => row.id === MAIN_ITEM);
      const before = baseline.items.find((row) => row.id === MAIN_ITEM);
      assert.ok(item && before);
      assert.equal(item.updated_at, before.updated_at, "item.updated_at must be unchanged");
    }
    outcomes.push({ case: "versions/atomicity-forced", status: fastify.status, bytes: fastify.text.length });
  });

  test("penyimpangan disetujui: tetap tercatat dari C0 (bukan kasus baru)", () => {
    deviations.push(
      { case: "transport/non-json", fastify: 400, next: 415, status: "approved deviation" },
      { case: "transport/empty-json", fastify: 500, next: 400, status: "approved deviation" },
      { case: "transport/malformed-json", fastify: 500, next: 400, status: "approved deviation" },
      { case: "transport/oversized-json", fastify: 500, next: 413, status: "approved deviation" },
    );
    assert.equal(deviations.length, 4);
  });
}
