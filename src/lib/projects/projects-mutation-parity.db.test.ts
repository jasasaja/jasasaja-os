// Paritas mutasi P3/P4/P6/P7: dua scratch DB nyata dari SQL migrasi yang sama.
// Fastify app.inject (sesi legacy + origin + JSON + X-CSRF-Token) versus
// Route Handler Next (Request -> Response, requireOwner di-stub).
// DATE dibaca di aplikasi HANYA lewat Drizzle; `pg` dipakai di tes ini hanya sebagai
// pembanding literal (to_char/::text), bukan jalur aplikasi.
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
import { registerProjectRoutes } from "../../../server/src/modules/projects/routes.ts";
import { POST as postProjects } from "../../app/api/projects/route.ts";
import { PATCH as patchProject } from "../../app/api/projects/[projectId]/route.ts";
import { POST as postMilestone } from "../../app/api/projects/[projectId]/milestones/route.ts";
import { PATCH as patchMilestone } from "../../app/api/projects/[projectId]/milestones/[milestoneId]/route.ts";
import { MAX_JSON_BODY_BYTES } from "../http/body.ts";

const { Client } = pg;
type PgClient = InstanceType<typeof pg.Client>;

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const FASTIFY_DB_NAME =
  process.env.IT_PROJECTS_MUTATION_PARITY_DB_FASTIFY?.trim() ||
  "jasasaja_os_projects_mutation_parity_fastify_test";
const NEXT_DB_NAME =
  process.env.IT_PROJECTS_MUTATION_PARITY_DB_NEXT?.trim() ||
  "jasasaja_os_projects_mutation_parity_next_test";
const APP_ORIGIN = "http://localhost:3100";
const OWNER_EMAIL = "owner@example.com";

const PROJECT_SEED = "11111111-1111-4111-8111-111111111111";
const OTHER_PROJECT = "22222222-2222-4222-8222-222222222222";
const MILESTONE_SEED = "33333333-3333-4333-8333-333333333333";
const TASK_SEED = "44444444-4444-4444-8444-444444444444";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";
const SEED_CREATED = "2026-01-01T00:00:00.000000";
const SEED_UPDATED = "2026-01-02T00:00:00.000000";
const SEED_TARGET_DATE = "2026-03-15";
const SEED_DUE_DATE = "2026-03-20";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const DB_TS_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

type RouteKey = "P3" | "P4" | "P6" | "P7";
type Outcome = { status: number; text: string; body: unknown };
type ProjectRow = {
  id: string;
  name: string;
  description: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};
type MilestoneRow = {
  id: string;
  project_id: string;
  title: string;
  target_date: string | null;
  status: string;
  created_at: string;
  updated_at: string;
};
type TaskRow = {
  id: string;
  project_id: string;
  milestone_id: string | null;
  title: string;
  description: string | null;
  status: string;
  due_date: string | null;
  handbook_item_id: string | null;
  lesson_id: string | null;
  created_at: string;
  updated_at: string;
};
type DbState = { projects: ProjectRow[]; milestones: MilestoneRow[]; tasks: TaskRow[] };
type Verify = (fastifyState: DbState, nextState: DbState) => void;
type ParityOptions = {
  params?: { projectId: string; milestoneId?: string };
  verify?: Verify;
  expectedDate?: string | null;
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
      const result = await client.query("SELECT 1");
      return result.rowCount === 1;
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
    await client.query(`TRUNCATE project_tasks, project_milestones, projects RESTART IDENTITY CASCADE`);
    await client.query(
      `INSERT INTO projects (id, name, description, status, created_at, updated_at)
       VALUES ($1, 'Seeded Project', 'Seeded description', 'Planned', $3, $4),
              ($2, 'Other Project', null, 'Planned', $3, $4)`,
      [PROJECT_SEED, OTHER_PROJECT, SEED_CREATED, SEED_UPDATED],
    );
    await client.query(
      `INSERT INTO project_milestones
        (id, project_id, title, target_date, status, created_at, updated_at)
       VALUES ($1, $2, 'Seeded Milestone', $3::date, 'Planned', $4, $5)`,
      [MILESTONE_SEED, PROJECT_SEED, SEED_TARGET_DATE, SEED_CREATED, SEED_UPDATED],
    );
    await client.query(
      `INSERT INTO project_tasks
        (id, project_id, milestone_id, title, description, status, due_date,
         handbook_item_id, lesson_id, created_at, updated_at)
       VALUES ($1, $2, $3, 'Seeded Task', null, 'Todo', $4::date, null, null, $5, $6)`,
      [TASK_SEED, PROJECT_SEED, MILESTONE_SEED, SEED_DUE_DATE, SEED_CREATED, SEED_UPDATED],
    );
  });
}

async function readState(url: string): Promise<DbState> {
  return withClient(url, async (client) => {
    const projects = await client.query(
      `SELECT id, name, description, status,
              to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS created_at,
              to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS updated_at
       FROM projects ORDER BY name, id`,
    );
    const milestones = await client.query(
      `SELECT id, project_id, title, target_date::text AS target_date, status,
              to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS created_at,
              to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS updated_at
       FROM project_milestones ORDER BY title, id`,
    );
    const tasks = await client.query(
      `SELECT id, project_id, milestone_id, title, description, status,
              due_date::text AS due_date, handbook_item_id, lesson_id,
              to_char(created_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS created_at,
              to_char(updated_at, 'YYYY-MM-DD"T"HH24:MI:SS.US') AS updated_at
       FROM project_tasks ORDER BY title, id`,
    );
    return JSON.parse(JSON.stringify({
      projects: projects.rows,
      milestones: milestones.rows,
      tasks: tasks.rows,
    })) as DbState;
  });
}

// Hanya UUID dan timestamp yang dihasilkan server yang diganti; nilainya tetap
// diverifikasi formatsnya lebih dulu. projectId/targetDate/status tidak dinormalisasi.
function normalize(text: string): { body: unknown; text: string } {
  const body = JSON.parse(text, (key: string, value: unknown) => {
    if (key === "id") {
      assert.equal(typeof value, "string", "id must be a UUID string");
      assert.match(value as string, UUID_RE, "id must be a UUID");
      return "<id>";
    }
    if (key === "createdAt" || key === "updatedAt") {
      assert.equal(typeof value, "string", `${key} must be an ISO timestamp`);
      assert.match(value as string, ISO_RE, `${key} must be an ISO timestamp`);
      return "<timestamp>";
    }
    return value;
  });
  return { body, text: JSON.stringify(body) };
}

function normalizeState(state: DbState): unknown {
  return JSON.parse(JSON.stringify(state), (key: string, value: unknown) => {
    if (key === "id") {
      assert.match(value as string, UUID_RE, "DB id must be a UUID");
      return "<id>";
    }
    if (key === "created_at" || key === "updated_at") {
      assert.match(value as string, DB_TS_RE, "DB timestamp must be ISO-like");
      return "<timestamp>";
    }
    return value;
  });
}

function compareStates(fastifyState: DbState, nextState: DbState): void {
  const fastifyNormalized = normalizeState(fastifyState);
  const nextNormalized = normalizeState(nextState);
  assert.deepEqual(nextNormalized, fastifyNormalized, "DB state must match exactly after id/timestamp markers");
  assert.equal(
    JSON.stringify(nextNormalized),
    JSON.stringify(fastifyNormalized),
    "DB state key order must match exactly",
  );
}

function assertBaselineState(state: DbState): void {
  assert.equal(state.projects.length, 2);
  assert.equal(state.milestones.length, 1);
  assert.equal(state.tasks.length, 1);
  const seeded = state.projects.find((row) => row.id === PROJECT_SEED);
  const other = state.projects.find((row) => row.id === OTHER_PROJECT);
  assert.ok(seeded);
  assert.ok(other);
  assert.equal(seeded.name, "Seeded Project");
  assert.equal(seeded.description, "Seeded description");
  assert.equal(seeded.status, "Planned");
  assert.equal(seeded.created_at, SEED_CREATED);
  assert.equal(seeded.updated_at, SEED_UPDATED);
  assert.equal(other.name, "Other Project");
  const milestone = state.milestones[0];
  assert.ok(milestone);
  assert.equal(milestone.id, MILESTONE_SEED);
  assert.equal(milestone.project_id, PROJECT_SEED);
  assert.equal(milestone.title, "Seeded Milestone");
  assert.equal(milestone.target_date, SEED_TARGET_DATE);
  assert.equal(milestone.status, "Planned");
  assert.equal(milestone.created_at, SEED_CREATED);
  assert.equal(milestone.updated_at, SEED_UPDATED);
  const task = state.tasks[0];
  assert.ok(task);
  assert.equal(task.id, TASK_SEED);
  assert.equal(task.project_id, PROJECT_SEED);
  assert.equal(task.milestone_id, MILESTONE_SEED);
  assert.equal(task.due_date, SEED_DUE_DATE);
  assert.equal(task.created_at, SEED_CREATED);
  assert.equal(task.updated_at, SEED_UPDATED);
}

const baselineAndEqual: Verify = (_fastifyState, nextState) => {
  assertBaselineState(nextState);
};

async function assertDateLiteral(url: string, id: string, expected: string | null): Promise<string | null> {
  return withClient(url, async (client) => {
    const result = await client.query(
      `SELECT target_date::text AS raw_text, to_char(target_date, 'YYYY-MM-DD') AS formatted
       FROM project_milestones WHERE id = $1`,
      [id],
    );
    const row = result.rows[0] as { raw_text: string | null; formatted: string | null } | undefined;
    const actual = row?.raw_text ?? null;
    assert.equal(actual, row?.formatted ?? null, "::text and to_char must agree");
    assert.equal(actual, expected, "DATE literal must not shift by a day");
    if (actual !== null) assert.match(actual, DATE_RE);
    return actual;
  });
}

function assertCreatedProject(state: DbState, expected: { name: string; description: string | null; status: string }): void {
  assert.equal(state.projects.length, 3);
  assert.equal(state.milestones.length, 1);
  assert.equal(state.tasks.length, 1);
  const created = state.projects.find((row) => row.id !== PROJECT_SEED && row.id !== OTHER_PROJECT);
  assert.ok(created);
  assert.equal(created.name, expected.name);
  assert.equal(created.description, expected.description);
  assert.equal(created.status, expected.status);
  assert.match(created.created_at, DB_TS_RE);
  assert.match(created.updated_at, DB_TS_RE);
  assert.ok(created.updated_at > SEED_UPDATED);
  const seeded = state.projects.find((row) => row.id === PROJECT_SEED);
  assert.ok(seeded);
  assert.equal(seeded.updated_at, SEED_UPDATED);
}

function assertPatchedProject(state: DbState): void {
  assert.equal(state.projects.length, 2);
  assert.equal(state.milestones.length, 1);
  assert.equal(state.tasks.length, 1);
  const patched = state.projects.find((row) => row.id === PROJECT_SEED);
  assert.ok(patched);
  assert.equal(patched.name, "Updated Project");
  assert.equal(patched.description, "Updated description");
  assert.equal(patched.status, "Active");
  assert.equal(patched.created_at, SEED_CREATED);
  assert.ok(patched.updated_at > SEED_UPDATED);
  const other = state.projects.find((row) => row.id === OTHER_PROJECT);
  assert.ok(other);
  assert.equal(other.updated_at, SEED_UPDATED);
}

function assertCreatedMilestone(state: DbState, expected: { title: string; targetDate: string | null }): void {
  assert.equal(state.projects.length, 2);
  assert.equal(state.milestones.length, 2);
  assert.equal(state.tasks.length, 1);
  const created = state.milestones.find((row) => row.id !== MILESTONE_SEED);
  assert.ok(created);
  assert.equal(created.project_id, PROJECT_SEED);
  assert.equal(created.title, expected.title);
  assert.equal(created.target_date, expected.targetDate);
  assert.equal(created.status, "Planned");
  assert.match(created.created_at, DB_TS_RE);
  assert.ok(created.updated_at > SEED_UPDATED);
  const seeded = state.milestones.find((row) => row.id === MILESTONE_SEED);
  assert.ok(seeded);
  assert.equal(seeded.target_date, SEED_TARGET_DATE);
  assert.equal(seeded.updated_at, SEED_UPDATED);
}

function assertPatchedMilestone(state: DbState, expected: { title: string; status: string; targetDate: string | null }): void {
  assert.equal(state.projects.length, 2);
  assert.equal(state.milestones.length, 1);
  assert.equal(state.tasks.length, 1);
  const patched = state.milestones[0];
  assert.ok(patched);
  assert.equal(patched.id, MILESTONE_SEED);
  assert.equal(patched.title, expected.title);
  assert.equal(patched.status, expected.status);
  assert.equal(patched.target_date, expected.targetDate);
  assert.equal(patched.created_at, SEED_CREATED);
  assert.ok(patched.updated_at > SEED_UPDATED);
}

const pgVersion = await (async () => {
  if (!(await canConnect())) return "unavailable";
  return withClient(ADMIN_DB_URL, async (client) => {
    const result = await client.query("SELECT version() AS version");
    return String(result.rows[0]?.version ?? "unknown");
  });
})();

if (pgVersion === "unavailable") {
  test("projects mutation parity (scratch DB) - skipped (postgres unavailable)", {
    skip: "postgres unavailable at IT_ADMIN_DATABASE_URL/DATABASE_URL/default",
  }, () => {});
} else {
  assert.match(pgVersion, /PostgreSQL 18\b/, "parity harness requires PostgreSQL 18");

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
  const dateChecks: Array<{
    case: string;
    input: string | null;
    fastifyResponse: string | null;
    fastifyDb: string | null;
    nextResponse: string | null;
    nextDb: string | null;
  }> = [];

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
      await resetAndSeed(url);
    }

    await useDb(FASTIFY_DB_URL);
    app = Fastify();
    app.addHook("preHandler", authGuard);
    registerProjectRoutes(app);
    registerApiErrorHandlers(app);
    await app.ready();

    const session = await createSession({ ownerSubject: "projects-mutation-parity-owner", ownerEmail: OWNER_EMAIL });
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
    console.log(`PROJECTS_MUTATION_PARITY_TZ ${process.env.TZ ?? "system"}`);
    console.log(`PROJECTS_MUTATION_PARITY_PG ${pgVersion}`);
    console.log(`PROJECTS_MUTATION_CASES ${JSON.stringify(outcomes)}`);
    console.log(`PROJECTS_MUTATION_DATE_CHECKS ${JSON.stringify(dateChecks)}`);
    console.log(`PROJECTS_MUTATION_DEVIATIONS ${JSON.stringify(deviations)}`);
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

  function nextMutate(
    method: "POST" | "PATCH",
    route: RouteKey,
    urlPath: string,
    body: unknown,
    params?: { projectId: string; milestoneId?: string },
  ): Promise<Response> {
    const request = new Request(`http://localhost:3100${urlPath}`, {
      method,
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    const projectId = params?.projectId ?? PROJECT_SEED;
    const milestoneId = params?.milestoneId ?? MILESTONE_SEED;
    if (route === "P3") return postProjects(request);
    if (route === "P4") return patchProject(request, { params: Promise.resolve({ projectId }) });
    if (route === "P6") return postMilestone(request, { params: Promise.resolve({ projectId }) });
    return patchMilestone(request, { params: Promise.resolve({ projectId, milestoneId }) });
  }

  async function outcome(response: Response): Promise<Outcome> {
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) };
  }

  async function parity(
    name: string,
    route: RouteKey,
    method: "POST" | "PATCH",
    urlPath: string,
    body: unknown,
    options: ParityOptions = {},
  ): Promise<Outcome> {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);

    await useDb(FASTIFY_DB_URL);
    const fastify = await fastifyMutate(method, urlPath, body);
    await useDb(NEXT_DB_URL);
    const next = await outcome(await nextMutate(method, route, urlPath, body, options.params));

    assert.equal(next.status, fastify.status, `${name}: status`);
    const fastifyNormalized = normalize(fastify.text);
    const nextNormalized = normalize(next.text);
    assert.deepEqual(nextNormalized.body, fastifyNormalized.body, `${name}: normalized body`);
    assert.equal(nextNormalized.text, fastifyNormalized.text, `${name}: raw JSON after marker replacement`);

    const fastifyState = await readState(FASTIFY_DB_URL);
    const nextState = await readState(NEXT_DB_URL);
    (options.verify ?? baselineAndEqual)(fastifyState, nextState);
    compareStates(fastifyState, nextState);

    if (options.expectedDate !== undefined) {
      const fastifyBody = fastify.body as { data?: { id?: string; targetDate?: string | null } };
      const nextBody = next.body as { data?: { id?: string; targetDate?: string | null } };
      const responseFastify = fastifyBody.data?.targetDate ?? null;
      const responseNext = nextBody.data?.targetDate ?? null;
      assert.equal(responseFastify, options.expectedDate, `${name}: Fastify Drizzle response date`);
      assert.equal(responseNext, options.expectedDate, `${name}: Next Drizzle response date`);
      const fastifyDb = await assertDateLiteral(FASTIFY_DB_URL, String(fastifyBody.data?.id), options.expectedDate);
      const nextDb = await assertDateLiteral(NEXT_DB_URL, String(nextBody.data?.id), options.expectedDate);
      dateChecks.push({
        case: name,
        input: options.expectedDate,
        fastifyResponse: responseFastify,
        fastifyDb,
        nextResponse: responseNext,
        nextDb,
      });
    }

    outcomes.push({ case: name, status: fastify.status, bytes: fastify.text.length });
    return fastify;
  }

  test("P3 sukses: 201, default Planned, keadaan DB identik", { timeout: 180000 }, async () => {
    const result = await parity("post/success-default", "P3", "POST", "/api/projects", {
      name: "Parity Project",
    }, {
      verify: (fastifyState, nextState) => {
        const expected = { name: "Parity Project", description: null, status: "Planned" };
        assertCreatedProject(fastifyState, expected);
        assertCreatedProject(nextState, expected);
      },
    });
    assert.equal(result.status, 201);
    const data = (normalize(result.text).body as { data: Record<string, unknown> }).data;
    assert.equal(data.milestoneCount, 0);
    assert.equal(data.taskCount, 0);
  });

  test("P3 validasi: nama kosong, terlalu panjang, dan kunci asing", { timeout: 180000 }, async () => {
    const empty = await parity("post/name-empty", "P3", "POST", "/api/projects", { name: "  " });
    const long = await parity("post/name-long", "P3", "POST", "/api/projects", { name: "x".repeat(201) });
    const unknown = await parity("post/unknown-key", "P3", "POST", "/api/projects", {
      name: "Parity Project",
      stage: "Idea",
    });
    assert.equal(empty.status, 400);
    assert.equal(long.status, 400);
    assert.equal(unknown.status, 400);
  });

  test("P4 sukses: 200, name/description/status berubah, hitungan child tetap benar", { timeout: 180000 }, async () => {
    const result = await parity("patch/success", "P4", "PATCH", `/api/projects/${PROJECT_SEED}`, {
      name: "Updated Project",
      description: "Updated description",
      status: "Active",
    }, {
      verify: (fastifyState, nextState) => {
        assertPatchedProject(fastifyState);
        assertPatchedProject(nextState);
      },
    });
    assert.equal(result.status, 200);
    const data = (normalize(result.text).body as { data: { milestoneCount: number; taskCount: number } }).data;
    assert.equal(data.milestoneCount, 1);
    assert.equal(data.taskCount, 1);
  });

  test("P4 proyek tak ada: 404 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity("patch/project-missing", "P4", "PATCH", `/api/projects/${MISSING_UUID}`, {
      name: "Updated Project",
    }, { params: { projectId: MISSING_UUID } });
    assert.equal(result.status, 404);
  });

  test("P4 body kosong dan status tak valid: 400 tanpa perubahan", { timeout: 180000 }, async () => {
    const empty = await parity("patch/empty-body", "P4", "PATCH", `/api/projects/${PROJECT_SEED}`, {});
    const invalid = await parity("patch/status-invalid", "P4", "PATCH", `/api/projects/${PROJECT_SEED}`, {
      status: "Unknown",
    });
    assert.equal(empty.status, 400);
    assert.equal(invalid.status, 400);
  });

  test("P6 sukses dengan dan tanpa targetDate", { timeout: 180000 }, async () => {
    const withDate = await parity("post-milestone/success-date", "P6", "POST", `/api/projects/${PROJECT_SEED}/milestones`, {
      title: "Parity Milestone",
      targetDate: SEED_TARGET_DATE,
    }, {
      expectedDate: SEED_TARGET_DATE,
      verify: (fastifyState, nextState) => {
        const expected = { title: "Parity Milestone", targetDate: SEED_TARGET_DATE };
        assertCreatedMilestone(fastifyState, expected);
        assertCreatedMilestone(nextState, expected);
      },
    });
    const withoutDate = await parity("post-milestone/success-no-date", "P6", "POST", `/api/projects/${PROJECT_SEED}/milestones`, {
      title: "Parity Milestone",
    }, {
      expectedDate: null,
      verify: (fastifyState, nextState) => {
        const expected = { title: "Parity Milestone", targetDate: null };
        assertCreatedMilestone(fastifyState, expected);
        assertCreatedMilestone(nextState, expected);
      },
    });
    assert.equal(withDate.status, 201);
    assert.equal(withoutDate.status, 201);
  });

  test("P6 validasi tanggal tak ada di kalender dan proyek tak ada", { timeout: 180000 }, async () => {
    const badDate = await parity("post-milestone/invalid-date", "P6", "POST", `/api/projects/${PROJECT_SEED}/milestones`, {
      title: "Parity Milestone",
      targetDate: "2026-02-30",
    });
    const missing = await parity("post-milestone/project-missing", "P6", "POST", `/api/projects/${MISSING_UUID}/milestones`, {
      title: "Parity Milestone",
    }, { params: { projectId: MISSING_UUID } });
    assert.equal(badDate.status, 400);
    assert.equal(missing.status, 404);
  });

  test("P7 sukses: judul/status/tanggal berubah", { timeout: 180000 }, async () => {
    const result = await parity("patch-milestone/success", "P7", "PATCH", `${`/api/projects/${PROJECT_SEED}/milestones`}/${MILESTONE_SEED}`, {
      title: "Updated Milestone",
      targetDate: SEED_TARGET_DATE,
      status: "Completed",
    }, {
      expectedDate: SEED_TARGET_DATE,
      verify: (fastifyState, nextState) => {
        const expected = { title: "Updated Milestone", status: "Completed", targetDate: SEED_TARGET_DATE };
        assertPatchedMilestone(fastifyState, expected);
        assertPatchedMilestone(nextState, expected);
      },
    });
    assert.equal(result.status, 200);
  });

  test("P7 targetDate null menghapus tanggal", { timeout: 180000 }, async () => {
    const result = await parity("patch-milestone/clear-date", "P7", "PATCH", `${`/api/projects/${PROJECT_SEED}/milestones`}/${MILESTONE_SEED}`, {
      targetDate: null,
    }, {
      expectedDate: null,
      verify: (fastifyState, nextState) => {
        const expected = { title: "Seeded Milestone", status: "Planned", targetDate: null };
        assertPatchedMilestone(fastifyState, expected);
        assertPatchedMilestone(nextState, expected);
      },
    });
    assert.equal(result.status, 200);
  });

  test("P7 404: milestone proyek lain, milestone tak ada, proyek tak ada", { timeout: 180000 }, async () => {
    const foreign = await parity(
      "patch-milestone/foreign-project",
      "P7",
      "PATCH",
      `/api/projects/${OTHER_PROJECT}/milestones/${MILESTONE_SEED}`,
      { title: "Updated Milestone" },
      { params: { projectId: OTHER_PROJECT } },
    );
    const missingMilestone = await parity(
      "patch-milestone/milestone-missing",
      "P7",
      "PATCH",
      `/api/projects/${PROJECT_SEED}/milestones/${MISSING_UUID}`,
      { title: "Updated Milestone" },
      { params: { projectId: PROJECT_SEED, milestoneId: MISSING_UUID } },
    );
    const missingProject = await parity(
      "patch-milestone/project-missing",
      "P7",
      "PATCH",
      `/api/projects/${MISSING_UUID}/milestones/${MILESTONE_SEED}`,
      { title: "Updated Milestone" },
      { params: { projectId: MISSING_UUID } },
    );
    assert.equal(foreign.status, 404);
    assert.equal(missingMilestone.status, 404);
    assert.equal(missingProject.status, 404);
  });

  test("P7 tanggal tak ada di kalender: 400 tanpa perubahan", { timeout: 180000 }, async () => {
    const result = await parity(
      "patch-milestone/invalid-date",
      "P7",
      "PATCH",
      `/api/projects/${PROJECT_SEED}/milestones/${MILESTONE_SEED}`,
      { targetDate: "2026-02-30" },
    );
    assert.equal(result.status, 400);
  });

  test("batas tanggal ADR-009: 2026-01-01, 2026-12-31, 2028-02-29", { timeout: 180000 }, async () => {
    for (const boundary of ["2026-01-01", "2026-12-31", "2028-02-29"]) {
      const created = await parity(
        `date-boundary/post/${boundary}`,
        "P6",
        "POST",
        `/api/projects/${PROJECT_SEED}/milestones`,
        { title: `Boundary ${boundary}`, targetDate: boundary },
        {
          expectedDate: boundary,
          verify: (fastifyState, nextState) => {
            const expected = { title: `Boundary ${boundary}`, targetDate: boundary };
            assertCreatedMilestone(fastifyState, expected);
            assertCreatedMilestone(nextState, expected);
          },
        },
      );
      assert.equal(created.status, 201);
      const patched = await parity(
        `date-boundary/patch/${boundary}`,
        "P7",
        "PATCH",
        `/api/projects/${PROJECT_SEED}/milestones/${MILESTONE_SEED}`,
        { targetDate: boundary },
        {
          expectedDate: boundary,
          verify: (fastifyState, nextState) => {
            const expected = { title: "Seeded Milestone", status: "Planned", targetDate: boundary };
            assertPatchedMilestone(fastifyState, expected);
            assertPatchedMilestone(nextState, expected);
          },
        },
      );
      assert.equal(patched.status, 200);
    }
  });

  test("penyimpangan disetujui: non-JSON Fastify 400 vs Next 415", { timeout: 180000 }, async () => {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    await useDb(FASTIFY_DB_URL);
    const fastify = await app.inject({
      method: "POST",
      url: "/api/projects",
      headers: { cookie, origin: APP_ORIGIN, "content-type": "text/plain" },
      payload: "{}",
    });
    await useDb(NEXT_DB_URL);
    const next = await postProjects(new Request("http://localhost:3100/api/projects", {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "text/plain" },
      body: "{}",
    }));
    assert.equal(fastify.statusCode, 400);
    assert.equal(next.status, 415);
    deviations.push({ case: "transport/non-json", fastify: fastify.statusCode, next: next.status, status: "approved deviation" });
    compareStates(await readState(FASTIFY_DB_URL), await readState(NEXT_DB_URL));
  });

  test("penyimpangan disetujui: JSON rusak/kosong 500 vs 400 dan body besar 500 vs 413", { timeout: 180000 }, async () => {
    const rawCases = [
      { case: "transport/empty-json", fastifyPayload: "", nextBody: undefined as string | undefined, nextStatus: 400 },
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
        url: "/api/projects",
        headers: { cookie, origin: APP_ORIGIN, "content-type": "application/json" },
        payload: rawCase.fastifyPayload,
      });
      await useDb(NEXT_DB_URL);
      const next = await postProjects(new Request("http://localhost:3100/api/projects", {
        method: "POST",
        headers: { origin: APP_ORIGIN, "content-type": "application/json" },
        ...(rawCase.nextBody === undefined ? {} : { body: rawCase.nextBody }),
      }));
      assert.equal(fastify.statusCode, 500, `${rawCase.case}: Fastify status`);
      assert.equal(next.status, rawCase.nextStatus, `${rawCase.case}: Next status`);
      deviations.push({
        case: rawCase.case,
        fastify: fastify.statusCode,
        next: next.status,
        status: "approved deviation",
      });
      compareStates(await readState(FASTIFY_DB_URL), await readState(NEXT_DB_URL));
    }
  });

  test("penyimpangan disetujui: X-CSRF-Token hanya di Fastify", { timeout: 180000 }, async () => {
    await resetAndSeed(FASTIFY_DB_URL);
    await resetAndSeed(NEXT_DB_URL);
    await useDb(FASTIFY_DB_URL);
    const fastify = await app.inject({
      method: "POST",
      url: "/api/projects",
      headers: { cookie, origin: APP_ORIGIN, "content-type": "application/json" },
      payload: JSON.stringify({ name: "Tanpa CSRF" }),
    });
    await useDb(NEXT_DB_URL);
    const next = await outcome(await postProjects(new Request("http://localhost:3100/api/projects", {
      method: "POST",
      headers: { origin: APP_ORIGIN, "content-type": "application/json" },
      body: JSON.stringify({ name: "Tanpa CSRF" }),
    })));
    assert.equal(fastify.statusCode, 403);
    assert.equal(next.status, 201);
    deviations.push({
      case: "transport/csrf-token",
      fastify: fastify.statusCode,
      next: next.status,
      status: "approved deviation",
    });
  });
}
