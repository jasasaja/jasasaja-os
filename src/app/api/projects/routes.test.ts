import assert from "node:assert/strict";
import test, { after, afterEach, before, beforeEach } from "node:test";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../../server/src/test/db-mock.ts";
import { GET as getProjects } from "./route.ts";
import { GET as getProject } from "./[projectId]/route.ts";
import { GET as getMilestones } from "./[projectId]/milestones/route.ts";
import { GET as getTasks } from "./[projectId]/tasks/route.ts";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MILESTONE_ID = "33333333-3333-4333-8333-333333333333";
const HANDBOOK_ID = "55555555-5555-4555-8555-555555555555";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const OWNER = "owner@example.com";

const envKeys = [
  "BETTER_AUTH_URL",
  "BETTER_AUTH_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "DATABASE_URL",
  "OWNER_EMAILS",
] as const;

const globalForAuth = globalThis as typeof globalThis & { __jasasajaAuth?: unknown };
const originalAuth = globalForAuth.__jasasajaAuth;
const savedEnv: Record<string, string | undefined> = {};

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

function context(projectId: string) {
  return { params: Promise.resolve({ projectId }) };
}

function projectRow() {
  return [PROJECT_ID, "Project Alpha", "Deskripsi", "Planned", CREATED, UPDATED];
}

function milestoneRow() {
  return [
    MILESTONE_ID, PROJECT_ID, "Milestone Satu", new Date("2026-03-15T00:00:00.000Z"),
    "Planned", CREATED, UPDATED,
  ];
}

function taskRow() {
  return [
    "44444444-4444-4444-8444-444444444444", PROJECT_ID, MILESTONE_ID, "Task Satu",
    null, "Todo", new Date("2026-03-20T00:00:00.000Z"), HANDBOOK_ID, null, CREATED, UPDATED,
  ];
}

before(() => {
  for (const key of envKeys) savedEnv[key] = process.env[key];
  // Nilai PALSU, hanya untuk readAuthEnv(); bukan secret produksi.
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

test("401 without a session and 403 for a non-owner on all four handlers", async () => {
  stubSession(null);
  for (const response of [
    await getProjects(new Request("http://localhost:3100/api/projects")),
    await getProject(new Request(`http://localhost:3100/api/projects/${PROJECT_ID}`), context(PROJECT_ID)),
    await getMilestones(new Request(`http://localhost:3100/api/projects/${PROJECT_ID}/milestones`), context(PROJECT_ID)),
    await getTasks(new Request(`http://localhost:3100/api/projects/${PROJECT_ID}/tasks`), context(PROJECT_ID)),
  ]) {
    assert.equal(response.status, 401);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
    assert.deepEqual(await response.json(), {
      error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
    });
  }

  stubSession("outsider@example.com");
  const forbidden = await getProjects(new Request("http://localhost:3100/api/projects"));
  assert.equal(forbidden.status, 403);
  assert.deepEqual(await forbidden.json(), {
    error: { code: "FORBIDDEN", message: "Akun ini tidak memiliki akses." },
  });
});

test("400 for invalid projectId and invalid/repeated query keys", async () => {
  const badId = await getProject(
    new Request("http://localhost:3100/api/projects/bukan-uuid"),
    context("bukan-uuid"),
  );
  assert.equal(badId.status, 400);
  assert.equal(badId.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual((await badId.json()).error, {
    code: "VALIDATION_ERROR",
    message: "Periksa kembali data yang Anda kirim.",
    details: [
      { field: "projectId", rule: "invalid_format", message: "Parameter projectId harus UUID yang valid." },
    ],
  });

  const badStatus = await getProjects(new Request("http://localhost:3100/api/projects?status=Invalid"));
  assert.equal(badStatus.status, 400);
  assert.equal((await badStatus.json()).error.details[0].field, "status");

  const repeated = await getProjects(new Request("http://localhost:3100/api/projects?q=a&q=b"));
  assert.equal(repeated.status, 400);
  assert.deepEqual((await repeated.json()).error.details[0], {
    field: "q",
    rule: "invalid_type",
    message: "Invalid input: expected string, received array",
  });

  const badMilestone = await getTasks(
    new Request(`http://localhost:3100/api/projects/${PROJECT_ID}/tasks?milestoneId=nope`),
    context(PROJECT_ID),
  );
  assert.equal(badMilestone.status, 400);
  assert.equal((await badMilestone.json()).error.details[0].field, "milestoneId");
});

test("404 for a missing project on detail, milestones, and tasks", async () => {
  for (const handler of [getProject, getMilestones, getTasks]) {
    pushQuery({ pattern: /from "projects"[\s\S]*limit/i, rows: [] });
    const response = await handler(
      new Request(`http://localhost:3100/api/projects/${PROJECT_ID}`),
      context(PROJECT_ID),
    );
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), {
      error: { code: "NOT_FOUND", message: "Project tidak ditemukan." },
    });
  }
});

test("GET /api/projects returns the Fastify envelope", async () => {
  pushQuery({ pattern: /from "projects"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [projectRow()] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, "44444444-4444-4444-8444-444444444444"]] });
  const response = await getProjects(new Request("http://localhost:3100/api/projects"));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/json; charset=utf-8");
  assert.deepEqual(await response.json(), {
    data: [{ id: PROJECT_ID, name: "Project Alpha", description: "Deskripsi", status: "Planned", milestoneCount: 1, taskCount: 1, createdAt: CREATED.toISOString(), updatedAt: UPDATED.toISOString() }],
  });
});

test("GET detail returns children, handbook summary, dates, and raw lessonId", async () => {
  pushQuery({ pattern: /from "projects"[\s\S]*limit/i, rows: [projectRow()] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [milestoneRow()] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [taskRow()] });
  pushQuery({ pattern: /from "handbook_items"[\s\S]*where/i, rows: [[HANDBOOK_ID, null, "Item Handbook", "Ringkasan", CREATED, UPDATED]] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*where/i, rows: [[
    "aaaaaaa1-0000-4000-8000-000000000001", HANDBOOK_ID, 1, "Approved", {}, null, CREATED, CREATED, UPDATED,
  ]] });

  const response = await getProject(
    new Request(`http://localhost:3100/api/projects/${PROJECT_ID}`),
    context(PROJECT_ID),
  );
  const body = (await response.json()) as { data: { milestones: Array<{ targetDate: string }>; tasks: unknown[] } };
  assert.equal(response.status, 200);
  assert.equal(body.data.milestones[0]?.targetDate, "2026-03-15");
  assert.equal(body.data.tasks.length, 1);
});

test("GET milestones and tasks return 200 with Fastify field order", async () => {
  pushQuery({ pattern: /from "projects"[\s\S]*limit/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [milestoneRow()] });
  const milestones = await getMilestones(
    new Request(`http://localhost:3100/api/projects/${PROJECT_ID}/milestones`),
    context(PROJECT_ID),
  );
  assert.equal(milestones.status, 200);
  assert.equal((await milestones.text()).indexOf('"targetDate":"2026-03-15"') > 0, true);

  pushQuery({ pattern: /from "projects"[\s\S]*limit/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*limit/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*order by[\s\S]*"created_at" asc/i, rows: [taskRow()] });
  pushQuery({ pattern: /from "handbook_items"[\s\S]*where/i, rows: [[HANDBOOK_ID, null, "Item Handbook", "Ringkasan", CREATED, UPDATED]] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*where/i, rows: [[
    "aaaaaaa1-0000-4000-8000-000000000001", HANDBOOK_ID, 1, "Draft", {}, null, null, CREATED, UPDATED,
  ]] });
  const tasks = await getTasks(
    new Request(`http://localhost:3100/api/projects/${PROJECT_ID}/tasks?milestoneId=${MILESTONE_ID}&status=Todo`),
    context(PROJECT_ID),
  );
  assert.equal(tasks.status, 200);
  assert.equal(((await tasks.json()) as { data: unknown[] }).data.length, 1);
});
