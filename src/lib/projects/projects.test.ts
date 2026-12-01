import assert from "node:assert/strict";
import test, { after, afterEach, before } from "node:test";
import { getDb } from "../../../server/src/modules/shared/core/db.ts";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../server/src/test/db-mock.ts";
import { formatZodDetails, parseFastifyQuery } from "../http/validation.ts";
import { sanitizeSearchTerm as handbookSanitizeSearchTerm } from "../handbook/schemas.ts";
import { resolveVersions } from "../handbook/mappers.ts";
import {
  resolveHandbookReference,
  toDateString,
  toMilestone,
  toProjectSummary,
  toTask,
} from "./mappers.ts";
import {
  assertMilestoneInProject,
  countProjectChildren,
  getProject,
  listMilestones,
  listProjects,
  listTasks,
} from "./queries.ts";
import {
  listProjectsQuerySchema,
  listTasksQuerySchema,
  projectIdParamSchema,
  sanitizeSearchTerm,
} from "./schemas.ts";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MILESTONE_ID = "33333333-3333-4333-8333-333333333333";
const TASK_ID = "44444444-4444-4444-8444-444444444444";
const HANDBOOK_ID = "55555555-5555-4555-8555-555555555555";
const LESSON_ID = "66666666-6666-4666-8666-666666666666";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const CONTENT = { purpose: [{ type: "paragraph", text: "Tujuan" }] };

type VersionStatus = "Draft" | "Approved" | "Deprecated";

function versionRow(overrides: { version?: number; status?: VersionStatus } = {}) {
  return {
    id: `${overrides.version ?? 1}0000000-0000-4000-8000-000000000000`,
    handbookItemId: HANDBOOK_ID,
    version: overrides.version ?? 1,
    status: overrides.status ?? "Draft",
    contentJson: CONTENT,
    changeNote: null,
    approvedAt: overrides.status === "Approved" ? CREATED : null,
    createdAt: CREATED,
    updatedAt: UPDATED,
  };
}

function handbookItemRow() {
  return {
    id: HANDBOOK_ID,
    categoryId: null,
    title: "Item Handbook",
    summary: "Ringkasan",
    createdAt: CREATED,
    updatedAt: UPDATED,
  };
}

// Salinan literal dari server/src/modules/projects/routes.ts:212-237. Fungsi aslinya
// tidak di-export, jadi pembanding ini membuktikan perilaku identik tanpa menyentuh Fastify.
function fastifyResolveHandbookReference(
  item: ReturnType<typeof handbookItemRow>,
  versions: ReturnType<typeof versionRow>[],
) {
  let approved: (typeof versions)[number] | null = null;
  let latest: (typeof versions)[number] | null = null;

  for (const version of versions) {
    if (!latest || version.version > latest.version) {
      latest = version;
    }
    if (version.status === "Approved" && (!approved || version.version > approved.version)) {
      approved = version;
    }
  }

  const display = approved ?? latest;
  return {
    id: item.id,
    title: item.title,
    summary: item.summary,
    status: display?.status ?? "Draft",
    version: display?.version ?? 0,
    hasApprovedVersion: approved !== null,
  };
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

function taskRow(overrides: Record<number, unknown> = {}) {
  const row: unknown[] = [
    TASK_ID,
    PROJECT_ID,
    MILESTONE_ID,
    "Task Satu",
    "Deskripsi task",
    "Todo",
    new Date("2026-03-20T00:00:00.000Z"),
    HANDBOOK_ID,
    LESSON_ID,
    CREATED,
    UPDATED,
  ];
  for (const [key, value] of Object.entries(overrides)) row[Number(key)] = value;
  return row;
}

test("sanitizeSearchTerm is an independent copy with handbook behavior", () => {
  for (const value of ["  Code  Review ", "50%_off\\x", "%_\\", "a+b"]) {
    assert.equal(sanitizeSearchTerm(value), handbookSanitizeSearchTerm(value));
  }
  assert.equal(sanitizeSearchTerm("50%_off\\x"), "50 off x");
});

test("resolveHandbookReference matches Fastify for Approved, Draft-only, Deprecated-only, and no versions", () => {
  const item = handbookItemRow();
  const cases = [
    [versionRow({ version: 1, status: "Approved" }), versionRow({ version: 2, status: "Draft" })],
    [versionRow({ version: 3, status: "Draft" })],
    [versionRow({ version: 2, status: "Deprecated" })],
    [],
  ];
  for (const versions of cases) {
    assert.deepEqual(
      resolveHandbookReference(item, versions),
      fastifyResolveHandbookReference(item, versions),
    );
    const { approved, latest } = resolveVersions(versions);
    assert.equal(resolveHandbookReference(item, versions).hasApprovedVersion, approved !== null);
    assert.equal(
      resolveHandbookReference(item, versions).version,
      (approved ?? latest)?.version ?? 0,
    );
  }
  assert.deepEqual(resolveHandbookReference(item, cases[0]!), {
    id: HANDBOOK_ID,
    title: "Item Handbook",
    summary: "Ringkasan",
    status: "Approved",
    version: 1,
    hasApprovedVersion: true,
  });
  assert.deepEqual(resolveHandbookReference(item, cases[2]!), {
    id: HANDBOOK_ID,
    title: "Item Handbook",
    summary: "Ringkasan",
    status: "Deprecated",
    version: 2,
    hasApprovedVersion: false,
  });
});

test("toDateString and mappers preserve Fastify null handling and field order", () => {
  assert.equal(toDateString(null), null);
  assert.equal(toDateString(new Date("2026-03-15T00:00:00.000Z")), "2026-03-15");
  assert.deepEqual(Object.keys(toProjectSummary({} as never, 2, 3)), [
    "id", "name", "description", "status", "milestoneCount", "taskCount", "createdAt", "updatedAt",
  ]);
  assert.deepEqual(Object.keys(toMilestone({} as never)), [
    "id", "projectId", "title", "targetDate", "status", "createdAt", "updatedAt",
  ]);
  assert.deepEqual(Object.keys(toTask({} as never, null)), [
    "id", "projectId", "milestoneId", "title", "description", "status", "dueDate",
    "handbookItemId", "handbookItem", "lessonId", "createdAt", "updatedAt",
  ]);
});

test("read schemas validate params and queries like Fastify, including repeated keys", () => {
  assert.equal(projectIdParamSchema.parse({ projectId: PROJECT_ID }).projectId, PROJECT_ID);
  assert.equal(projectIdParamSchema.safeParse({ projectId: "bukan-uuid" }).success, false);
  assert.deepEqual(listProjectsQuerySchema.parse({ q: "  review  ", status: "Active" }), {
    q: "review", status: "Active",
  });
  assert.equal(listProjectsQuerySchema.safeParse({ status: "Invalid" }).success, false);
  assert.equal(listProjectsQuerySchema.safeParse({ unknown: "x" }).success, false);
  assert.equal(listTasksQuerySchema.safeParse({ milestoneId: "nope" }).success, false);
  assert.equal(listTasksQuerySchema.safeParse({ status: "Review" }).success, false);

  // Fastify mengubah kunci berulang menjadi array; Zod menolak array untuk `q`.
  const repeated = listProjectsQuerySchema.safeParse(parseFastifyQuery("q=a&q=b"));
  assert.equal(repeated.success, false);
  assert.deepEqual(formatZodDetails(listProjectsQuerySchema.safeParse({ q: ["a", "b"] }).error!), [
    { field: "q", rule: "invalid_type", message: "Invalid input: expected string, received array" },
  ]);

  const repeatedTask = listTasksQuerySchema.safeParse(parseFastifyQuery("status=Todo&status=Done"));
  assert.equal(repeatedTask.success, false);
});

before(() => {
  installDbMock();
});

afterEach(() => {
  assertDbMockDone();
  resetDbMock();
});

after(async () => {
  await teardownDbMock();
});

test("countProjectChildren uses the injected db", async () => {
  pushQuery({ pattern: /from "project_milestones" where/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks" where/i, rows: [[TASK_ID], [TASK_ID]] });
  assert.deepEqual(await countProjectChildren(getDb().db, PROJECT_ID), {
    milestoneCount: 1,
    taskCount: 2,
  });
});

test("listProjects orders by created_at, filters status in JS, and counts children", async () => {
  pushQuery({
    pattern: /from "projects"[\s\S]*order by[\s\S]*"created_at" asc/is,
    rows: [projectRow(), projectRow({ 0: "22222222-2222-4222-8222-222222222222", 3: "Active" })],
  });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, TASK_ID]] });
  const result = await listProjects(getDb().db, { status: "Planned" });
  assert.deepEqual(result.data.map((row) => [row.id, row.status, row.milestoneCount, row.taskCount]), [
    [PROJECT_ID, "Planned", 1, 1],
  ]);
});

test("listProjects q sanitizes LIKE wildcards before searching", async () => {
  pushQuery({
    pattern: /from "projects"[\s\S]*ilike/is,
    rows: [projectRow()],
  });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*where[\s\S]*"project_id" in/i, rows: [[PROJECT_ID, TASK_ID]] });
  const result = await listProjects(getDb().db, { q: "50%_off" });
  assert.equal(result.data.length, 1);
});

test("getProject throws the same 404 as Fastify when the project is missing", async () => {
  pushQuery({ pattern: /from "projects".*limit/i, rows: [] });
  await assert.rejects(getProject(getDb().db, PROJECT_ID), (error: unknown) => {
    const err = error as { statusCode: number; code: string; message: string };
    assert.equal(err.statusCode, 404);
    assert.equal(err.code, "NOT_FOUND");
    assert.equal(err.message, "Project tidak ditemukan.");
    return true;
  });
});

test("getProject keeps handbook summary, raw lessonId, and dates", async () => {
  pushQuery({ pattern: /from "projects".*limit/i, rows: [projectRow()] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*order by[\s\S]*"created_at" asc/is, rows: [milestoneRow()] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*order by[\s\S]*"created_at" asc/is, rows: [taskRow()] });
  pushQuery({ pattern: /from "handbook_items"[\s\S]*where/i, rows: [Object.values(handbookItemRow())] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*where/i, rows: [Object.values(versionRow({ version: 1, status: "Approved" })), Object.values(versionRow({ version: 2, status: "Draft" }))] });

  const result = await getProject(getDb().db, PROJECT_ID);
  assert.equal(result.data.milestones[0]?.targetDate, "2026-03-15");
  assert.deepEqual(result.data.tasks[0]?.handbookItem, {
    id: HANDBOOK_ID,
    title: "Item Handbook",
    summary: "Ringkasan",
    status: "Approved",
    version: 1,
    hasApprovedVersion: true,
  });
  assert.equal(result.data.tasks[0]?.lessonId, LESSON_ID);
  assert.equal(result.data.tasks[0]?.dueDate, "2026-03-20");
});

test("listMilestones validates project existence before selecting children", async () => {
  pushQuery({ pattern: /from "projects".*limit/i, rows: [] });
  await assert.rejects(listMilestones(getDb().db, PROJECT_ID), (error: unknown) => {
    assert.equal((error as { statusCode: number }).statusCode, 404);
    return true;
  });

  pushQuery({ pattern: /from "projects".*limit/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones"[\s\S]*order by[\s\S]*"created_at" asc/is, rows: [milestoneRow({ 3: null })] });
  const result = await listMilestones(getDb().db, PROJECT_ID);
  assert.equal(result.data[0]?.targetDate, null);
});

test("assertMilestoneInProject rejects a milestone from another project", async () => {
  pushQuery({ pattern: /from "project_milestones".*limit/i, rows: [] });
  await assert.rejects(
    assertMilestoneInProject(getDb().db, PROJECT_ID, MILESTONE_ID),
    (error: unknown) => {
      const err = error as { statusCode: number; code: string; message: string };
      assert.equal(err.statusCode, 404);
      assert.equal(err.code, "NOT_FOUND");
      assert.equal(err.message, "Milestone tidak ditemukan pada project ini.");
      return true;
    },
  );
});

test("listTasks applies project/milestone/status filters and resolves references", async () => {
  pushQuery({ pattern: /from "projects".*limit/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones".*limit/i, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*order by[\s\S]*"created_at" asc/is, rows: [taskRow()] });
  pushQuery({ pattern: /from "handbook_items"[\s\S]*where/i, rows: [Object.values(handbookItemRow())] });
  pushQuery({ pattern: /from "handbook_item_versions"[\s\S]*where/i, rows: [Object.values(versionRow({ version: 1, status: "Draft" }))] });

  const result = await listTasks(getDb().db, PROJECT_ID, {
    milestoneId: MILESTONE_ID,
    status: "Todo",
  });
  assert.equal(result.data.length, 1);
  assert.deepEqual(result.data[0]?.handbookItem, {
    id: HANDBOOK_ID,
    title: "Item Handbook",
    summary: "Ringkasan",
    status: "Draft",
    version: 1,
    hasApprovedVersion: false,
  });
});

test("listTasks without references skips handbook lookups", async () => {
  pushQuery({ pattern: /from "projects".*limit/i, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_tasks"[\s\S]*order by[\s\S]*"created_at" asc/is, rows: [taskRow({ 7: null, 8: null })] });
  const result = await listTasks(getDb().db, PROJECT_ID, {});
  assert.equal(result.data[0]?.handbookItem, null);
  assert.equal(result.data[0]?.lessonId, null);
});
