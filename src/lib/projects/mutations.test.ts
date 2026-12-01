// SERVER-ONLY. Tes murni (db-mock) untuk ekstraksi mutasi P3/P4/P6/P7.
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
import { formatZodDetails } from "../http/validation.ts";
import {
  createMilestone,
  createProject,
  updateMilestone,
  updateProject,
} from "./mutations.ts";
import {
  calendarDateSchema,
  createMilestoneBodySchema,
  createProjectBodySchema,
  milestoneIdParamSchema,
  updateMilestoneBodySchema,
  updateProjectBodySchema,
} from "./schemas.ts";

type ProjectDb = ReturnType<typeof getDb>["db"];

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const MILESTONE_ID = "33333333-3333-4333-8333-333333333333";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");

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

// Merekam nilai yang diserahkan ke Drizzle tanpa mengubah db-mock server.
function captureWrites(db: ProjectDb) {
  const inserts: Array<Record<string, unknown>> = [];
  const updates: Array<Record<string, unknown>> = [];

  function wrap(builder: object): object {
    return new Proxy(builder, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === "values" && typeof value === "function") {
          return (...args: unknown[]) => {
            const values = args[0];
            if (values && typeof values === "object") {
              inserts.push(values as Record<string, unknown>);
            }
            return wrap(Reflect.apply(value, target, args) as object);
          };
        }
        if (prop === "set" && typeof value === "function") {
          return (...args: unknown[]) => {
            const values = args[0];
            if (values && typeof values === "object") {
              updates.push(values as Record<string, unknown>);
            }
            return wrap(Reflect.apply(value, target, args) as object);
          };
        }
        if (typeof value === "function") {
          return (...args: unknown[]) => Reflect.apply(value, target, args);
        }
        return value;
      },
    });
  }

  const proxy = new Proxy(db, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value === "function") {
        return (...args: unknown[]) => {
          const result = Reflect.apply(value, target, args);
          return result && typeof result === "object" ? wrap(result) : result;
        };
      }
      return value;
    },
  });

  return { db: proxy as ProjectDb, inserts, updates };
}

function appError(error: unknown, message: string): boolean {
  const failure = error as { statusCode?: number; code?: string; message?: string };
  assert.equal(failure.statusCode, 404);
  assert.equal(failure.code, "NOT_FOUND");
  assert.equal(failure.message, message);
  return true;
}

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

test("calendarDateSchema: format kalender nyata diterima, tanggal tak ada dan format salah ditolak", () => {
  for (const value of ["2026-01-01", "2026-12-31", "2028-02-29"]) {
    assert.equal(calendarDateSchema.parse(value), value);
  }
  for (const value of ["2026-02-30", "2026-13-01", "2026-00-10", "2026-1-01", "2026-01-01T00:00:00Z", ""]) {
    assert.equal(calendarDateSchema.safeParse(value).success, false, value);
  }
});

test("skema create/update project: trim, batas panjang, strict, dan minimal satu field", () => {
  assert.deepEqual(
    createProjectBodySchema.parse({ name: "  Alpha  ", description: "  Deskripsi  ", status: "Active" }),
    { name: "Alpha", description: "Deskripsi", status: "Active" },
  );
  assert.deepEqual(createProjectBodySchema.parse({ name: "Alpha" }), { name: "Alpha" });
  assert.equal(createProjectBodySchema.safeParse({ name: "   " }).success, false);
  assert.equal(createProjectBodySchema.safeParse({ name: "a".repeat(201) }).success, false);
  assert.equal(createProjectBodySchema.safeParse({ name: "Alpha", description: "a".repeat(2001) }).success, false);
  assert.equal(createProjectBodySchema.safeParse({ name: "Alpha", status: "Unknown" }).success, false);
  assert.equal(createProjectBodySchema.safeParse({ name: "Alpha", stage: "Idea" }).success, false);
  assert.equal(createProjectBodySchema.safeParse({}).success, false);

  assert.deepEqual(updateProjectBodySchema.parse({ name: "  Alpha  ", description: null }), {
    name: "Alpha",
    description: null,
  });
  assert.equal(updateProjectBodySchema.safeParse({ name: "" }).success, false);
  assert.equal(updateProjectBodySchema.safeParse({ name: "a".repeat(201) }).success, false);
  assert.equal(updateProjectBodySchema.safeParse({ description: "a".repeat(2001) }).success, false);
  assert.equal(updateProjectBodySchema.safeParse({ status: "Unknown" }).success, false);
  assert.equal(updateProjectBodySchema.safeParse({ unknown: "x" }).success, false);

  const empty = updateProjectBodySchema.safeParse({});
  assert.equal(empty.success, false);
  if (!empty.success) {
    assert.deepEqual(formatZodDetails(empty.error), [
      { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
    ]);
  }
});

test("skema milestone: judul, status, tanggal, strict, minimal satu field, dan parameter UUID", () => {
  assert.deepEqual(
    createMilestoneBodySchema.parse({ title: "  Milestone  ", targetDate: "2026-03-15", status: "Completed" }),
    { title: "Milestone", targetDate: "2026-03-15", status: "Completed" },
  );
  assert.equal(createMilestoneBodySchema.safeParse({ title: "   " }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({ title: "a".repeat(201) }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({ title: "Milestone", targetDate: "2026-02-30" }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({ title: "Milestone", targetDate: "15-03-2026" }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({ title: "Milestone", status: "Done" }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({ title: "Milestone", handbookItemId: null }).success, false);
  assert.equal(createMilestoneBodySchema.safeParse({}).success, false);

  assert.deepEqual(updateMilestoneBodySchema.parse({ targetDate: null }), { targetDate: null });
  assert.equal(updateMilestoneBodySchema.safeParse({ title: "a".repeat(201) }).success, false);
  assert.equal(updateMilestoneBodySchema.safeParse({ targetDate: "2026-02-30" }).success, false);
  assert.equal(updateMilestoneBodySchema.safeParse({ status: "Done" }).success, false);
  assert.equal(updateMilestoneBodySchema.safeParse({ unknown: "x" }).success, false);
  const empty = updateMilestoneBodySchema.safeParse({});
  assert.equal(empty.success, false);
  if (!empty.success) {
    assert.deepEqual(formatZodDetails(empty.error), [
      { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
    ]);
  }

  assert.equal(
    milestoneIdParamSchema.safeParse({ projectId: PROJECT_ID, milestoneId: MILESTONE_ID }).success,
    true,
  );
  assert.equal(milestoneIdParamSchema.safeParse({ projectId: "nope", milestoneId: MILESTONE_ID }).success, false);
  assert.equal(milestoneIdParamSchema.safeParse({ projectId: PROJECT_ID, milestoneId: "nope" }).success, false);
});

test("createProject: INSERT tunggal dengan default Planned/null lalu ringkasan dengan child 0", async () => {
  pushQuery({ pattern: /insert into "projects".*returning/is, rows: [projectRow()] });
  const writes = captureWrites(getDb().db);

  const result = await createProject(writes.db, createProjectBodySchema.parse({ name: "Project Alpha" }));

  assert.equal(writes.inserts.length, 1);
  assert.equal(writes.inserts[0].name, "Project Alpha");
  assert.equal(writes.inserts[0].description, null);
  assert.equal(writes.inserts[0].status, "Planned");
  assert.deepEqual(Object.keys(result.data), [
    "id", "name", "description", "status", "milestoneCount", "taskCount", "createdAt", "updatedAt",
  ]);
  assert.equal(result.data.milestoneCount, 0);
  assert.equal(result.data.taskCount, 0);
  assert.equal(result.data.createdAt, CREATED);
});

test("createProject: status dan deskripsi eksplisit diteruskan apa adanya", async () => {
  pushQuery({ pattern: /insert into "projects".*returning/is, rows: [projectRow({ 3: "Archived" })] });
  const writes = captureWrites(getDb().db);

  await createProject(writes.db, createProjectBodySchema.parse({
    name: "Project Alpha",
    description: "Deskripsi",
    status: "Archived",
  }));

  assert.equal(writes.inserts[0].description, "Deskripsi");
  assert.equal(writes.inserts[0].status, "Archived");
});

test("updateProject: UPDATE RETURNING, cek 404, baru hitung child dengan urutan query tetap", async () => {
  pushQuery({ pattern: /update "projects" set .*returning/is, rows: [projectRow({ 1: "Project Baru", 3: "Active" })] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/is, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /select "id" from "project_tasks" where/is, rows: [[PROJECT_ID], ["44444444-4444-4444-8444-444444444444"]] });
  const writes = captureWrites(getDb().db);

  const result = await updateProject(writes.db, PROJECT_ID, { name: "Project Baru", status: "Active" });

  assert.equal(writes.updates.length, 1);
  assert.equal(writes.updates[0].name, "Project Baru");
  assert.equal(writes.updates[0].status, "Active");
  assert.equal(writes.updates[0].description, undefined);
  assert.equal(result.data.milestoneCount, 1);
  assert.equal(result.data.taskCount, 2);
});

test("updateProject: description null diteruskan dan proyek tak ada menghasilkan 404 tanpa query child", async () => {
  pushQuery({ pattern: /update "projects" set .*returning/is, rows: [projectRow({ 2: null })] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/is, rows: [] });
  pushQuery({ pattern: /select "id" from "project_tasks" where/is, rows: [] });
  const writes = captureWrites(getDb().db);
  const result = await updateProject(writes.db, PROJECT_ID, { description: null });
  assert.equal(writes.updates[0].description, null);
  assert.equal(result.data.description, null);

  pushQuery({ pattern: /update "projects" set .*returning/is, rows: [] });
  await assert.rejects(
    updateProject(getDb().db, PROJECT_ID, { name: "Project Baru" }),
    (error: unknown) => appError(error, "Project tidak ditemukan."),
  );
});

test("createMilestone: cek proyek ada → INSERT dengan targetDate Drizzle dan default Planned", async () => {
  pushQuery({ pattern: /select "id" from "projects" where "projects"\."id" = \$1 limit \$2/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /insert into "project_milestones".*returning/is, rows: [milestoneRow()] });
  const writes = captureWrites(getDb().db);

  const result = await createMilestone(writes.db, PROJECT_ID, {
    title: "Milestone Satu",
    targetDate: "2026-03-15",
  });

  assert.equal(writes.inserts.length, 1);
  assert.ok(writes.inserts[0].targetDate instanceof Date);
  assert.equal((writes.inserts[0].targetDate as Date).toISOString(), "2026-03-15T00:00:00.000Z");
  assert.equal(writes.inserts[0].status, "Planned");
  assert.deepEqual(Object.keys(result.data), [
    "id", "projectId", "title", "targetDate", "status", "createdAt", "updatedAt",
  ]);
  assert.equal(result.data.targetDate, "2026-03-15");
});

test("createMilestone: tanpa targetDate menyimpan null; proyek tak ada → 404 tanpa INSERT", async () => {
  pushQuery({ pattern: /from "projects" where/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /insert into "project_milestones".*returning/is, rows: [milestoneRow({ 3: null })] });
  const writes = captureWrites(getDb().db);
  const result = await createMilestone(writes.db, PROJECT_ID, { title: "Milestone Satu" });
  assert.equal(writes.inserts[0].targetDate, null);
  assert.equal(result.data.targetDate, null);

  pushQuery({ pattern: /select "id" from "projects" where/is, rows: [] });
  await assert.rejects(
    createMilestone(getDb().db, PROJECT_ID, { title: "Milestone Satu" }),
    (error: unknown) => appError(error, "Project tidak ditemukan."),
  );
});

test("updateMilestone: urutan cek proyek → cek milestone → UPDATE RETURNING", async () => {
  pushQuery({ pattern: /select "id" from "projects" where/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/is, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /update "project_milestones" set .*returning/is, rows: [milestoneRow({ 2: "Judul Baru", 3: "2026-12-31", 4: "Completed" })] });
  const writes = captureWrites(getDb().db);

  const result = await updateMilestone(writes.db, PROJECT_ID, MILESTONE_ID, {
    title: "Judul Baru",
    targetDate: "2026-12-31",
    status: "Completed",
  });

  assert.equal(writes.updates.length, 1);
  assert.equal(writes.updates[0].title, "Judul Baru");
  assert.ok(writes.updates[0].targetDate instanceof Date);
  assert.equal((writes.updates[0].targetDate as Date).toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(writes.updates[0].status, "Completed");
  assert.equal(result.data.targetDate, "2026-12-31");
});

test("updateMilestone: targetDate null menghapus tanggal tanpa menyentuh field lain", async () => {
  pushQuery({ pattern: /from "projects" where/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones" where/is, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /update "project_milestones" set .*returning/is, rows: [milestoneRow({ 3: null })] });
  const writes = captureWrites(getDb().db);

  const result = await updateMilestone(writes.db, PROJECT_ID, MILESTONE_ID, { targetDate: null });

  assert.deepEqual(Object.keys(writes.updates[0]).sort(), ["targetDate", "updatedAt"]);
  assert.equal(writes.updates[0].targetDate, null);
  assert.equal(result.data.targetDate, null);
});

test("updateMilestone: milestone proyek lain dan proyek tak ada → 404 sebelum UPDATE", async () => {
  pushQuery({ pattern: /from "projects" where/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /select "id" from "project_milestones" where/is, rows: [] });
  await assert.rejects(
    updateMilestone(getDb().db, PROJECT_ID, MILESTONE_ID, { title: "Judul Baru" }),
    (error: unknown) => appError(error, "Milestone tidak ditemukan pada project ini."),
  );

  pushQuery({ pattern: /select "id" from "projects" where/is, rows: [] });
  await assert.rejects(
    updateMilestone(getDb().db, PROJECT_ID, MILESTONE_ID, { title: "Judul Baru" }),
    (error: unknown) => appError(error, "Project tidak ditemukan."),
  );

  pushQuery({ pattern: /from "projects" where/is, rows: [[PROJECT_ID]] });
  pushQuery({ pattern: /from "project_milestones" where/is, rows: [[MILESTONE_ID]] });
  pushQuery({ pattern: /update "project_milestones" set .*returning/is, rows: [] });
  await assert.rejects(
    updateMilestone(getDb().db, PROJECT_ID, MILESTONE_ID, { title: "Judul Baru" }),
    (error: unknown) => appError(error, "Milestone tidak ditemukan pada project ini."),
  );
});
