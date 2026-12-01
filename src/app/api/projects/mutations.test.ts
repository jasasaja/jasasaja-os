// SERVER-ONLY. Tes Route Handler mutasi P3/P4/P6/P7 dengan sesi dan db di-stub.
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
import { POST as postProjects } from "./route.ts";
import { PATCH as patchProject } from "./[projectId]/route.ts";
import { POST as postMilestone } from "./[projectId]/milestones/route.ts";
import { PATCH as patchMilestone } from "./[projectId]/milestones/[milestoneId]/route.ts";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MILESTONE_ID = "33333333-3333-4333-8333-333333333333";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const ORIGIN = "http://localhost:3100";
const OWNER = "owner@example.com";
const PROJECTS = "/api/projects";
const PROJECT = `/api/projects/${PROJECT_ID}`;
const MILESTONES = `${PROJECT}/milestones`;
const MILESTONE = `${MILESTONES}/${MILESTONE_ID}`;
const CHARSET = "application/json; charset=utf-8";
const VALIDATION_MESSAGE = "Periksa kembali data yang Anda kirim.";

type MutationContext = { params: Promise<{ projectId: string; milestoneId: string }> };
type Handler = (request: Request, context?: MutationContext) => Promise<Response>;

const cases: Array<{ name: string; handler: Handler; path: string; context: MutationContext | undefined; body: unknown }> = [
  { name: "P3", handler: (req) => postProjects(req), path: PROJECTS, context: undefined, body: { name: "Project Alpha" } },
  { name: "P4", handler: (req, ctx) => patchProject(req, ctx!), path: PROJECT, context: { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) }, body: { name: "Project Baru" } },
  { name: "P6", handler: (req, ctx) => postMilestone(req, ctx!), path: MILESTONES, context: { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) }, body: { title: "Milestone Satu" } },
  { name: "P7", handler: (req, ctx) => patchMilestone(req, ctx!), path: MILESTONE, context: { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) }, body: { title: "Judul Baru" } },
];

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

function projectRow(overrides: Record<number, unknown> = {}) {
  const row: unknown[] = [PROJECT_ID, "Project Alpha", "Deskripsi", "Planned", CREATED, UPDATED];
  for (const [key, value] of Object.entries(overrides)) row[Number(key)] = value;
  return row;
}

function milestoneRow(overrides: Record<number, unknown> = {}) {
  const row: unknown[] = [
    MILESTONE_ID,
    PROJECT_ID,
    "Milestone Satu",
    new Date("2026-03-15T00:00:00.000Z"),
    "Planned",
    CREATED,
    UPDATED,
  ];
  for (const [key, value] of Object.entries(overrides)) row[Number(key)] = value;
  return row;
}

async function assertBodyError(response: Response, status: 400 | 413): Promise<void> {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), {
    error: { code: "VALIDATION_ERROR", message: VALIDATION_MESSAGE },
  });
}

async function assertValidationDetails(response: Response): Promise<Array<{ field: string; rule: string; message: string }>> {
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; message: string; details: Array<{ field: string; rule: string; message: string }> };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.equal(body.error.message, VALIDATION_MESSAGE);
  return body.error.details;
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

test("P3/P4/P6/P7: 401 tanpa sesi dan 403 non-owner sebelum body dibaca", async () => {
  for (const route of cases) {
    stubSession(null);
    const unauthenticated = await route.handler(request("PATCH", route.path, payload(route.body)), route.context);
    assert.equal(unauthenticated.status, 401, route.name);
    assert.deepEqual(await unauthenticated.json(), {
      error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
    });

    stubSession("outsider@example.com");
    const forbidden = await route.handler(request("PATCH", route.path, payload(route.body)), route.context);
    assert.equal(forbidden.status, 403, route.name);
    assert.deepEqual(await forbidden.json(), {
      error: { code: "FORBIDDEN", message: "Akun ini tidak memiliki akses." },
    });
    stubSession(OWNER);
  }
});

test("P3/P4/P6/P7: origin salah 403 dan Content-Type bukan JSON 415", async () => {
  for (const route of cases) {
    const wrongOrigin = await route.handler(
      request("PATCH", route.path, payload(route.body), { origin: "https://evil.example" }),
      route.context,
    );
    assert.equal(wrongOrigin.status, 403, route.name);
    assert.deepEqual(await wrongOrigin.json(), {
      error: { code: "FORBIDDEN", message: "Origin request tidak diizinkan." },
    });

    const wrongMedia = await route.handler(
      request("PATCH", route.path, payload(route.body), { "content-type": "text/plain" }),
      route.context,
    );
    assert.equal(wrongMedia.status, 415, route.name);
    assert.deepEqual(await wrongMedia.json(), {
      error: { code: "VALIDATION_ERROR", message: "Content-Type harus application/json." },
    });
  }
});

test("urutan guard: 401 mengalahkan origin, origin mengalahkan param, body dibaca sebelum param", async () => {
  stubSession(null);
  const unauthenticated = await patchMilestone(
    request("PATCH", MILESTONE, payload({ title: "Judul Baru" }), { origin: "https://evil.example" }),
    { params: Promise.resolve({ projectId: "nope", milestoneId: "nope" }) },
  );
  assert.equal(unauthenticated.status, 401);

  stubSession(OWNER);
  const wrongOrigin = await patchMilestone(
    request("PATCH", MILESTONE, payload({ title: "Judul Baru" }), { origin: "https://evil.example" }),
    { params: Promise.resolve({ projectId: "nope", milestoneId: "nope" }) },
  );
  assert.equal(wrongOrigin.status, 403);

  await assertBodyError(
    await patchMilestone(request("PATCH", MILESTONE), {
      params: Promise.resolve({ projectId: "nope", milestoneId: "nope" }),
    }),
    400,
  );

  const details = await assertValidationDetails(
    await patchMilestone(request("PATCH", MILESTONE, payload({ title: "Judul Baru" })), {
      params: Promise.resolve({ projectId: "nope", milestoneId: MILESTONE_ID }),
    }),
  );
  assert.equal(details[0]?.field, "projectId");
});

test("P3/P4/P6/P7: JSON kosong/rusak → 400 (penyimpangan Fastify 500 yang disetujui)", async () => {
  for (const route of cases) {
    await assertBodyError(await route.handler(request("PATCH", route.path), route.context), 400);
    await assertBodyError(await route.handler(request("PATCH", route.path, ""), route.context), 400);
    await assertBodyError(await route.handler(request("PATCH", route.path, "{"), route.context), 400);
  }
});

test("P3/P4/P6/P7: body > 1 MiB → 413 tanpa Content-Length", async () => {
  const chunk = new TextEncoder().encode("a".repeat(65536));
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      pulls += 1;
      controller.enqueue(chunk);
    },
  });
  const oversized = new Request(`http://localhost:3100${PROJECTS}`, {
    method: "POST",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    body,
    ...({ duplex: "half" } as Record<string, unknown>),
  });
  assert.equal(oversized.headers.get("content-length"), null);
  await assertBodyError(await postProjects(oversized), 413);
  assert.ok(pulls >= 1);
  assert.ok(pulls <= MAX_JSON_BODY_BYTES / chunk.byteLength + 2, `pulls=${pulls}`);
});

test("P3/P6: validasi field dan kunci asing menolak sebelum menyentuh DB", async () => {
  const invalidCreate = await assertValidationDetails(
    await postProjects(request("POST", PROJECTS, payload({ name: "  ", stage: "Idea" }))),
  );
  assert.ok(invalidCreate.some((detail) => detail.field === "name"));
  assert.ok(invalidCreate.some((detail) => detail.rule === "unrecognized_keys"));

  const invalidMilestone = await assertValidationDetails(
    await postMilestone(
      request("POST", MILESTONES, payload({ title: "Milestone", targetDate: "2026-02-30" })),
      { params: Promise.resolve({ projectId: PROJECT_ID }) },
    ),
  );
  assert.deepEqual(invalidMilestone, [
    {
      field: "targetDate",
      rule: "custom",
      message: "Tanggal tidak valid.",
    },
  ]);

  const foreignKey = await assertValidationDetails(
    await postMilestone(
      request("POST", MILESTONES, payload({ title: "Milestone", handbookItemId: null })),
      { params: Promise.resolve({ projectId: PROJECT_ID }) },
    ),
  );
  assert.equal(foreignKey[0]?.rule, "unrecognized_keys");
});

test("P4/P7: body {} menghasilkan details custom persis Fastify", async () => {
  const project = await assertValidationDetails(
    await patchProject(request("PATCH", PROJECT, payload({})), {
      params: Promise.resolve({ projectId: PROJECT_ID }),
    }),
  );
  assert.deepEqual(project, [
    { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
  ]);

  const milestone = await assertValidationDetails(
    await patchMilestone(request("PATCH", MILESTONE, payload({})), {
      params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }),
    }),
  );
  assert.deepEqual(milestone, [
    { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
  ]);
});

test("P4/P7: UUID invalid dan status invalid ditolak 400 sebelum query", async () => {
  const badMilestoneId = await assertValidationDetails(
    await patchMilestone(request("PATCH", MILESTONE, payload({ status: "Done" })), {
      params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: "nope" }),
    }),
  );
  assert.equal(badMilestoneId[0]?.field, "milestoneId");

  const badStatus = await assertValidationDetails(
    await patchProject(request("PATCH", PROJECT, payload({ status: "Unknown" })), {
      params: Promise.resolve({ projectId: PROJECT_ID }),
    }),
  );
  assert.equal(badStatus[0]?.field, "status");
});

test("P4/P6/P7: 404 untuk project tak ada dan milestone milik proyek lain", async () => {
  pushQuery({ pattern: /update "projects" set [\s\S]*returning/i, rows: [] });
  const missingProject = await patchProject(
    request("PATCH", PROJECT, payload({ name: "Project Baru" })),
    { params: Promise.resolve({ projectId: PROJECT_ID }) },
  );
  assert.equal(missingProject.status, 404);
  assert.deepEqual(await missingProject.json(), {
    error: { code: "NOT_FOUND", message: "Project tidak ditemukan." },
  });

  pushQuery({ pattern: /select "id" from "projects" where/i, rows: [] });
  const missingOnCreate = await postMilestone(
    request("POST", MILESTONES, payload({ title: "Milestone Satu" })),
    { params: Promise.resolve({ projectId: PROJECT_ID }) },
  );
  assert.equal(missingOnCreate.status, 404);
  assert.deepEqual(await missingOnCreate.json(), {
    error: { code: "NOT_FOUND", message: "Project tidak ditemukan." },
  });

  pushQuery({ pattern: /select "id" from "projects" where/i, rows: [] });
  const missingOnPatch = await patchMilestone(
    request("PATCH", MILESTONE, payload({ title: "Judul Baru" })),
    { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) },
  );
  assert.equal(missingOnPatch.status, 404);

  pushQuery({ pattern: /from "projects" where/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/i, rows: [] });
  const foreignMilestone = await patchMilestone(
    request("PATCH", MILESTONE, payload({ title: "Judul Baru" })),
    { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) },
  );
  assert.equal(foreignMilestone.status, 404);
  assert.deepEqual(await foreignMilestone.json(), {
    error: { code: "NOT_FOUND", message: "Milestone tidak ditemukan pada project ini." },
  });
});

test("P3: 201 dengan ringkasan project dan content-type JSON charset", async () => {
  pushQuery({ pattern: /insert into "projects"[\s\S]*returning/i, rows: [projectRow()] });
  const response = await postProjects(request("POST", PROJECTS, payload({ name: "Project Alpha" })));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const body = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.data), [
    "id", "name", "description", "status", "milestoneCount", "taskCount", "createdAt", "updatedAt",
  ]);
  assert.equal(body.data.status, "Planned");
  assert.equal(body.data.milestoneCount, 0);
  assert.equal(body.data.taskCount, 0);
});

test("P4: 200 dengan hitungan child terbaru", async () => {
  pushQuery({ pattern: /update "projects" set [\s\S]*returning/i, rows: [projectRow({ 1: "Project Baru", 3: "Active" })] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /select "id" from "project_tasks" where/i, rows: [[PROJECT_ID], [PROJECT_ID]] });
  const response = await patchProject(
    request("PATCH", PROJECT, payload({ name: "Project Baru", status: "Active" })),
    { params: Promise.resolve({ projectId: PROJECT_ID }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const body = (await response.json()) as { data: Record<string, unknown> };
  assert.equal(body.data.name, "Project Baru");
  assert.equal(body.data.status, "Active");
  assert.equal(body.data.milestoneCount, 1);
  assert.equal(body.data.taskCount, 2);
});

test("P6: 201 dengan targetDate dan status default", async () => {
  pushQuery({ pattern: /select "id" from "projects" where/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /insert into "project_milestones"[\s\S]*returning/i, rows: [milestoneRow()] });
  const response = await postMilestone(
    request("POST", MILESTONES, payload({ title: "Milestone Satu", targetDate: "2026-03-15" })),
    { params: Promise.resolve({ projectId: PROJECT_ID }) },
  );
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("content-type"), CHARSET);
  const body = (await response.json()) as { data: Record<string, unknown> };
  assert.deepEqual(Object.keys(body.data), [
    "id", "projectId", "title", "targetDate", "status", "createdAt", "updatedAt",
  ]);
  assert.equal(body.data.targetDate, "2026-03-15");
  assert.equal(body.data.status, "Planned");
});

test("P7: 200 mengubah judul/status/tanggal, dan null menghapus tanggal", async () => {
  pushQuery({ pattern: /from "projects" where/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones" where/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /update "project_milestones" set [\s\S]*returning/i, rows: [milestoneRow({ 2: "Judul Baru", 3: "2026-12-31", 4: "Completed" })] });
  const changed = await patchMilestone(
    request("PATCH", MILESTONE, payload({ title: "Judul Baru", targetDate: "2026-12-31", status: "Completed" })),
    { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) },
  );
  assert.equal(changed.status, 200);
  assert.equal(changed.headers.get("content-type"), CHARSET);
  const changedBody = (await changed.json()) as { data: Record<string, unknown> };
  assert.equal(changedBody.data.title, "Judul Baru");
  assert.equal(changedBody.data.targetDate, "2026-12-31");
  assert.equal(changedBody.data.status, "Completed");

  pushQuery({ pattern: /from "projects" where/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones" where/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /update "project_milestones" set [\s\S]*returning/i, rows: [milestoneRow({ 3: null })] });
  const cleared = await patchMilestone(
    request("PATCH", MILESTONE, payload({ targetDate: null })),
    { params: Promise.resolve({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }) },
  );
  assert.equal(cleared.status, 200);
  const clearedBody = (await cleared.json()) as { data: { targetDate: string | null } };
  assert.equal(clearedBody.data.targetDate, null);
});
