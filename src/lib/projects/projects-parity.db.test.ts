// Paritas baca Projects: scratch DB nyata + migrasi SQL yang sama, Fastify app.inject
// versus Route Handler Next (Request -> Response). Mengikuti pola
// src/lib/handbook/handbook-parity.db.test.ts. Tanggal dibandingkan terhadap literal seed,
// bukan terhadap output aplikasi, supaya pergeseran TZ terdeteksi.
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
import { registerProjectRoutes } from "../../../server/src/modules/projects/routes.ts";
import { GET as getProjects } from "../../app/api/projects/route.ts";
import { GET as getProject } from "../../app/api/projects/[projectId]/route.ts";
import { GET as getMilestones } from "../../app/api/projects/[projectId]/milestones/route.ts";
import { GET as getTasks } from "../../app/api/projects/[projectId]/tasks/route.ts";

const { Client } = pg;

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  process.env.DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const SCRATCH_DB_NAME = process.env.IT_PROJECTS_PARITY_DB_NAME?.trim() || "jasasaja_os_projects_parity_test";
const APP_ORIGIN = "http://localhost:3100";

// ID proyek dan turunan sengaja tetap supaya urutan created_at deterministik.
const P_ALPHA = "11111111-1111-4111-8111-111111111111";
const P_BETA = "22222222-2222-4222-8222-222222222222";
const P_EMPTY = "33333333-3333-4333-8333-333333333333";
const M_ALPHA = "aaaaaaa1-0000-4000-8000-000000000001";
const M_ALPHA2 = "aaaaaaa2-0000-4000-8000-000000000002";
const M_BETA = "bbbbbbb1-0000-4000-8000-000000000001";
const T_ALPHA1 = "ccccccc1-0000-4000-8000-000000000001";
const T_ALPHA2 = "ccccccc2-0000-4000-8000-000000000002";
const T_ALPHA3 = "ccccccc3-0000-4000-8000-000000000003";
const T_BETA1 = "ccccccc4-0000-4000-8000-000000000004";
const H_APPROVED = "eeeeeee1-0000-4000-8000-000000000001";
const H_DRAFT = "eeeeeee2-0000-4000-8000-000000000002";
const H_DEPRECATED = "eeeeeee3-0000-4000-8000-000000000003";
const CAT = "fffffff1-0000-4000-8000-000000000001";
const LESSON_RAW = "ddddddd1-0000-4000-8000-000000000001";
const MISSING_UUID = "99999999-9999-4999-8999-999999999999";

// Literal tanggal seed. Dua nilai memakai offset TZ yang berbeda supaya pergeseran
// parse DATE terlihat jelas di Asia/Jakarta maupun America/Los_Angeles.
const TARGET_ALPHA = "2026-03-15";
const TARGET_BETA = "2026-12-01";
const DUE_ALPHA1 = "2026-03-20";
const DUE_ALPHA3 = "2026-04-01";
const DUE_BETA1 = "2026-12-05";

const CREATED = new Date("2026-01-01T00:00:00.000Z");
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
      `INSERT INTO handbook_categories (id, name, description, sort_order, created_at, updated_at)
       VALUES ($1, 'Kategori Proyek', 'Handbook proyek', 1, $2, $2)`,
      [CAT, CREATED],
    );
    await client.query(
      `INSERT INTO handbook_items (id, category_id, title, summary, created_at, updated_at) VALUES
        ($1, $4, 'Item Approved', 'Ringkasan approved', $5, $5),
        ($2, $4, 'Item Draft', 'Ringkasan draft', $5, $5),
        ($3, $4, 'Item Deprecated', 'Ringkasan deprecated', $5, $5)`,
      [H_APPROVED, H_DRAFT, H_DEPRECATED, CAT, CREATED],
    );
    await client.query(
      `INSERT INTO handbook_item_versions
        (id, handbook_item_id, version, status, content_json, change_note, approved_at, created_at, updated_at)
       VALUES
        ($1,  $4,  1, 'Approved',   $7::jsonb, 'v1', $11, $11, $11),
        ($2,  $4,  2, 'Draft',      $8::jsonb, 'v2', null, $11, $11),
        ($3,  $5,  3, 'Draft',      $8::jsonb, null, null, $11, $11),
        ($6,  $10, 4, 'Deprecated', $9::jsonb, null, null, $11, $11)`,
      [
        "aaaaaaa1-0000-4000-8000-000000000011",
        "aaaaaaa2-0000-4000-8000-000000000012",
        "aaaaaaa3-0000-4000-8000-000000000013",
        H_APPROVED,
        H_DRAFT,
        "aaaaaaa4-0000-4000-8000-000000000014",
        JSON.stringify(CONTENT),
        JSON.stringify({ ...CONTENT, purpose: [{ type: "paragraph", text: "Draft" }] }),
        JSON.stringify({ ...CONTENT, purpose: [{ type: "paragraph", text: "Deprecated" }] }),
        H_DEPRECATED,
        CREATED,
      ],
    );
    await client.query(
      `INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES
        ($1, 'Alpha 50%_Off', 'Deskripsi alpha', 'Active', $4, $4),
        ($2, 'Beta 50 off', 'Deskripsi beta', 'Planned', $5, $5),
        ($3, 'Gamma Empty', null, 'Completed', $6, $6)`,
      [P_ALPHA, P_BETA, P_EMPTY, CREATED,
        new Date("2026-01-03T00:00:00.000Z"), new Date("2026-01-05T00:00:00.000Z")],
    );
    await client.query(
      `INSERT INTO project_milestones (id, project_id, title, target_date, status, created_at, updated_at) VALUES
        ($1, $4, 'Milestone A1', $6::date, 'Planned', $8, $8),
        ($2, $4, 'Milestone A2', null, 'Completed', $9, $9),
        ($3, $5, 'Milestone B1', $7::date, 'In Progress', $10, $10)`,
      [M_ALPHA, M_ALPHA2, M_BETA, P_ALPHA, P_BETA,
        TARGET_ALPHA, TARGET_BETA,
        new Date("2026-02-01T00:00:00.000Z"), new Date("2026-02-03T00:00:00.000Z"), new Date("2026-02-05T00:00:00.000Z")],
    );
    await client.query(
      `INSERT INTO project_tasks
        (id, project_id, milestone_id, title, description, status, due_date, handbook_item_id,
         lesson_id, created_at, updated_at)
       VALUES
        ($1, $5,  $7, 'Task A1', 'Deskripsi A1', 'Todo',        $10::date, $13, $16, $17, $17),
        ($2, $5,  $8, 'Task A2', null,           'Done',        null,      $14, null, $18, $18),
        ($3, $5, null,'Task A3', null,           'Blocked',     $11::date, null, null, $19, $19),
        ($4, $6,  $9, 'Task B1', 'Deskripsi B1', 'In Progress', $12::date, $15, null, $20, $20)`,
      [
        T_ALPHA1, T_ALPHA2, T_ALPHA3, T_BETA1,
        P_ALPHA, P_BETA,
        M_ALPHA, M_ALPHA2, M_BETA,
        DUE_ALPHA1, DUE_ALPHA3, DUE_BETA1,
        H_APPROVED, H_DRAFT, H_DEPRECATED, LESSON_RAW,
        new Date("2026-03-01T00:00:00.000Z"), new Date("2026-03-03T00:00:00.000Z"),
        new Date("2026-03-05T00:00:00.000Z"), new Date("2026-03-07T00:00:00.000Z"),
      ],
    );
  } finally {
    await client.end();
  }
}

const dbReady = await canConnect();

if (!dbReady) {
  test("projects parity (scratch DB) - skipped (postgres unavailable)", {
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
    registerProjectRoutes(app);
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
    console.log(`PROJECT_PARITY_TZ ${process.env.TZ ?? "system"}`);
    console.log(`PROJECT_PARITY_CASES ${JSON.stringify(outcomes)}`);
  });

  async function fastifyGet(urlPath: string): Promise<Outcome> {
    const response = await app.inject({ method: "GET", url: urlPath, headers: { cookie } });
    return { status: response.statusCode, text: response.body, body: response.json() };
  }

  async function nextGet(urlPath: string, projectId?: string): Promise<Outcome> {
    const request = new Request(`http://localhost:3100${urlPath}`);
    const cleanPath = urlPath.split("?")[0] ?? urlPath;
    const parts = cleanPath.split("/").filter(Boolean);
    let response: Response;
    if (parts.length === 2) {
      response = await getProjects(request);
    } else if (parts[3] === "milestones") {
      assert.ok(projectId, "projectId required for milestones");
      response = await getMilestones(request, { params: Promise.resolve({ projectId }) });
    } else if (parts[3] === "tasks") {
      assert.ok(projectId, "projectId required for tasks");
      response = await getTasks(request, { params: Promise.resolve({ projectId }) });
    } else {
      assert.ok(projectId, "projectId required for detail");
      response = await getProject(request, { params: Promise.resolve({ projectId }) });
    }
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) };
  }

  async function parity(name: string, urlPath: string, projectId?: string): Promise<Outcome> {
    const fastify = await fastifyGet(urlPath);
    const next = await nextGet(urlPath, projectId);
    assert.equal(next.status, fastify.status, `${name}: status`);
    assert.deepEqual(next.body, fastify.body, `${name}: body`);
    // Membandingkan teks JSON juga menangkap beda urutan field, bukan hanya nilai.
    assert.equal(next.text, fastify.text, `${name}: serialized body / field order`);
    outcomes.push({ case: name, status: fastify.status, bytes: fastify.text.length });
    return fastify;
  }

  function dataOf(outcome: Outcome): { data: Record<string, unknown>[] } {
    return outcome.body as { data: Record<string, unknown>[] };
  }

  function objectOf(outcome: Outcome): { data: Record<string, unknown> } {
    return outcome.body as { data: Record<string, unknown> };
  }

  test("projects: semua proyek, urutan created_at, dan jumlah child", async () => {
    const result = await parity("projects/all", "/api/projects");
    assert.deepEqual(
      dataOf(result).data.map((row) => [row.id, row.name, row.milestoneCount, row.taskCount]),
      [[P_ALPHA, "Alpha 50%_Off", 2, 3], [P_BETA, "Beta 50 off", 1, 1], [P_EMPTY, "Gamma Empty", 0, 0]],
    );
  });

  test("projects: filter status, q, karakter khusus, dan kunci berulang", async () => {
    const active = await parity("projects/status-active", "/api/projects?status=Active");
    assert.deepEqual(dataOf(active).data.map((row) => row.id), [P_ALPHA]);

    const match = await parity("projects/q-match", "/api/projects?q=alpha");
    assert.deepEqual(dataOf(match).data.map((row) => row.id), [P_ALPHA]);

    // "50%_off" disanitasi jadi "50 off": wildcard LIKE tidak boleh mencocokkan Alpha.
    const special = await parity("projects/q-special", "/api/projects?q=50%25_off");
    assert.deepEqual(dataOf(special).data.map((row) => row.id), [P_BETA]);

    const noMatch = await parity("projects/q-no-match", "/api/projects?q=tidak-ada");
    assert.deepEqual(noMatch.body, { data: [] });

    const repeated = await parity("projects/q-repeated", "/api/projects?q=a&q=b");
    assert.equal(repeated.status, 400);
  });

  test("detail: children, literal tanggal, ringkasan handbook, lessonId mentah", async () => {
    const result = await parity("project/detail", `/api/projects/${P_ALPHA}`, P_ALPHA);
    const detail = objectOf(result).data;
    assert.equal(detail.milestoneCount, 2);
    assert.equal(detail.taskCount, 3);

    const milestones = detail.milestones as Array<Record<string, unknown>>;
    assert.deepEqual(milestones.map((row) => [row.id, row.targetDate]), [
      [M_ALPHA, TARGET_ALPHA],
      [M_ALPHA2, null],
    ]);

    const tasks = detail.tasks as Array<Record<string, unknown>>;
    assert.deepEqual(tasks.map((row) => [row.id, row.dueDate]), [
      [T_ALPHA1, DUE_ALPHA1],
      [T_ALPHA2, null],
      [T_ALPHA3, DUE_ALPHA3],
    ]);
    assert.deepEqual(tasks[0]?.handbookItem, {
      id: H_APPROVED,
      title: "Item Approved",
      summary: "Ringkasan approved",
      status: "Approved",
      version: 1,
      hasApprovedVersion: true,
    });
    assert.equal(tasks[0]?.lessonId, LESSON_RAW);
    assert.deepEqual(tasks[1]?.handbookItem, {
      id: H_DRAFT,
      title: "Item Draft",
      summary: "Ringkasan draft",
      status: "Draft",
      version: 3,
      hasApprovedVersion: false,
    });
    assert.equal(tasks[2]?.handbookItem, null);
  });

  test("detail: proyek yang tidak punya child tetap 200 dengan count nol", async () => {
    const result = await parity("project/detail-empty", `/api/projects/${P_EMPTY}`, P_EMPTY);
    const detail = objectOf(result).data;
    assert.equal(detail.milestoneCount, 0);
    assert.equal(detail.taskCount, 0);
    assert.deepEqual(detail.milestones, []);
    assert.deepEqual(detail.tasks, []);
  });

  test("milestones: daftar dan literal tanggal lintas proyek", async () => {
    const alpha = await parity("milestones/alpha", `/api/projects/${P_ALPHA}/milestones`, P_ALPHA);
    assert.deepEqual(
      dataOf(alpha).data.map((row) => [row.id, row.targetDate]),
      [[M_ALPHA, TARGET_ALPHA], [M_ALPHA2, null]],
    );

    const beta = await parity("milestones/beta", `/api/projects/${P_BETA}/milestones`, P_BETA);
    assert.deepEqual(
      dataOf(beta).data.map((row) => [row.id, row.targetDate]),
      [[M_BETA, TARGET_BETA]],
    );
  });

  test("tasks: filter milestoneId/status, dueDate, dan referensi Deprecated", async () => {
    const filtered = await parity(
      "tasks/alpha-filtered",
      `/api/projects/${P_ALPHA}/tasks?milestoneId=${M_ALPHA}&status=Todo`,
      P_ALPHA,
    );
    assert.deepEqual(
      dataOf(filtered).data.map((row) => [row.id, row.dueDate]),
      [[T_ALPHA1, DUE_ALPHA1]],
    );

    const all = await parity("tasks/alpha", `/api/projects/${P_ALPHA}/tasks`, P_ALPHA);
    assert.equal(dataOf(all).data.length, 3);

    const beta = await parity("tasks/beta", `/api/projects/${P_BETA}/tasks`, P_BETA);
    const betaTask = dataOf(beta).data[0]!;
    assert.equal(betaTask.dueDate, DUE_BETA1);
    assert.deepEqual(betaTask.handbookItem, {
      id: H_DEPRECATED,
      title: "Item Deprecated",
      summary: "Ringkasan deprecated",
      status: "Deprecated",
      version: 4,
      hasApprovedVersion: false,
    });
  });

  test("404: project tidak ada dan milestone dari project lain", async () => {
    for (const [name, urlPath] of [
      ["project/missing", `/api/projects/${MISSING_UUID}`],
      ["milestones/missing-project", `/api/projects/${MISSING_UUID}/milestones`],
      ["tasks/missing-project", `/api/projects/${MISSING_UUID}/tasks`],
    ] as const) {
      const result = await parity(name, urlPath, MISSING_UUID);
      assert.equal(result.status, 404);
      assert.deepEqual(result.body, {
        error: { code: "NOT_FOUND", message: "Project tidak ditemukan." },
      });
    }

    // M_BETAmilik P_BETA, bukan P_ALPHA: harus 404 di kedua implementasi.
    const foreign = await parity(
      "tasks/foreign-milestone",
      `/api/projects/${P_ALPHA}/tasks?milestoneId=${M_BETA}`,
      P_ALPHA,
    );
    assert.equal(foreign.status, 404);
    assert.deepEqual(foreign.body, {
      error: { code: "NOT_FOUND", message: "Milestone tidak ditemukan pada project ini." },
    });
  });

  test("400: projectId invalid, query invalid, dan kunci berulang", async () => {
    const badId = await parity("project/invalid-id", "/api/projects/bukan-uuid", "bukan-uuid");
    assert.equal(badId.status, 400);

    const badStatus = await parity("projects/status-invalid", "/api/projects?status=Invalid");
    assert.equal(badStatus.status, 400);

    const badMilestone = await parity(
      "tasks/milestone-invalid",
      `/api/projects/${P_ALPHA}/tasks?milestoneId=nope`,
      P_ALPHA,
    );
    assert.equal(badMilestone.status, 400);

    const repeated = await parity(
      "tasks/status-repeated",
      `/api/projects/${P_ALPHA}/tasks?status=Todo&status=Done`,
      P_ALPHA,
    );
    assert.equal(repeated.status, 400);
  });
}
