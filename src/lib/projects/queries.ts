// SERVER-ONLY. Empat query baca Projects. `db` SELALU diterima sebagai parameter
// (pool/getDb tetap dipanggil oleh handler), bukan dibuat di dalam modul ini.
// ORDER BY, filter status di JS, 404 NOT_FOUND, dan urutan query mengikuti Fastify.
import { and, asc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import {
  handbookItemVersions,
  handbookItems,
  projectMilestones,
  projectTasks,
  projects,
} from "../../../server/src/db/schema/index.ts";
import type { getDb } from "../../../server/src/modules/shared/core/db.ts";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";
import { resolveHandbookReference, toMilestone, toProjectSummary, toTask, type HandbookReference } from "./mappers.ts";
import { sanitizeSearchTerm, type ListProjectsQuery, type ListTasksQuery } from "./schemas.ts";

type ProjectDb = ReturnType<typeof getDb>["db"];

function projectNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Project tidak ditemukan.");
}

export async function countProjectChildren(
  db: ProjectDb,
  projectId: string,
): Promise<{ milestoneCount: number; taskCount: number }> {
  const [milestoneRows, taskRows] = await Promise.all([
    db
      .select({ id: projectMilestones.id })
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, projectId)),
    db
      .select({ id: projectTasks.id })
      .from(projectTasks)
      .where(eq(projectTasks.projectId, projectId)),
  ]);

  return { milestoneCount: milestoneRows.length, taskCount: taskRows.length };
}

export async function resolveHandbookReferences(
  db: ProjectDb,
  ids: (string | null)[],
): Promise<Map<string, HandbookReference>> {
  const handbookIds = Array.from(
    new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)),
  );
  const references = new Map<string, HandbookReference>();
  if (handbookIds.length === 0) return references;

  const [items, versions] = await Promise.all([
    db.select().from(handbookItems).where(inArray(handbookItems.id, handbookIds)),
    db
      .select()
      .from(handbookItemVersions)
      .where(inArray(handbookItemVersions.handbookItemId, handbookIds)),
  ]);

  const versionsByItem = new Map<string, (typeof handbookItemVersions.$inferSelect)[]>();
  for (const version of versions) {
    const list = versionsByItem.get(version.handbookItemId) ?? [];
    list.push(version);
    versionsByItem.set(version.handbookItemId, list);
  }

  for (const item of items) {
    references.set(
      item.id,
      resolveHandbookReference(item, versionsByItem.get(item.id) ?? []),
    );
  }

  return references;
}

export async function assertProjectExists(db: ProjectDb, projectId: string): Promise<void> {
  const rows = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.id, projectId))
    .limit(1);
  if (!rows[0]) {
    throw projectNotFound();
  }
}

export async function assertMilestoneInProject(
  db: ProjectDb,
  projectId: string,
  milestoneId: string,
): Promise<void> {
  const rows = await db
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(
      and(
        eq(projectMilestones.id, milestoneId),
        eq(projectMilestones.projectId, projectId),
      ),
    )
    .limit(1);
  if (!rows[0]) {
    throw new AppError(404, "NOT_FOUND", "Milestone tidak ditemukan pada project ini.");
  }
}

export async function listProjects(db: ProjectDb, query: ListProjectsQuery) {
  const filters: SQL[] = [];

  const term = query.q ? sanitizeSearchTerm(query.q) : "";
  if (term) {
    const pattern = `%${term}%`;
    const match = or(
      ilike(projects.name, pattern),
      ilike(projects.description, pattern),
    );
    if (match) {
      filters.push(match);
    }
  }

  const rows = await db
    .select()
    .from(projects)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(asc(projects.createdAt));

  const filtered = query.status ? rows.filter((row) => row.status === query.status) : rows;
  const projectIds = filtered.map((row) => row.id);

  const milestoneCountByProject = new Map<string, number>();
  const taskCountByProject = new Map<string, number>();

  if (projectIds.length > 0) {
    const milestones = await db
      .select({ projectId: projectMilestones.projectId })
      .from(projectMilestones)
      .where(inArray(projectMilestones.projectId, projectIds));

    for (const milestone of milestones) {
      milestoneCountByProject.set(
        milestone.projectId,
        (milestoneCountByProject.get(milestone.projectId) ?? 0) + 1,
      );
    }

    const tasks = await db
      .select({ projectId: projectTasks.projectId })
      .from(projectTasks)
      .where(inArray(projectTasks.projectId, projectIds));

    for (const task of tasks) {
      taskCountByProject.set(
        task.projectId,
        (taskCountByProject.get(task.projectId) ?? 0) + 1,
      );
    }
  }

  return {
    data: filtered.map((row) =>
      toProjectSummary(
        row,
        milestoneCountByProject.get(row.id) ?? 0,
        taskCountByProject.get(row.id) ?? 0,
      ),
    ),
  };
}

export async function getProject(db: ProjectDb, id: string) {
  const projectRows = await db
    .select()
    .from(projects)
    .where(eq(projects.id, id))
    .limit(1);

  const project = projectRows[0];
  if (!project) {
    throw projectNotFound();
  }

  const [milestones, tasks] = await Promise.all([
    db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, project.id))
      .orderBy(asc(projectMilestones.createdAt)),
    db
      .select()
      .from(projectTasks)
      .where(eq(projectTasks.projectId, project.id))
      .orderBy(asc(projectTasks.createdAt)),
  ]);

  const references = await resolveHandbookReferences(
    db,
    tasks.map((task) => task.handbookItemId),
  );

  return {
    data: {
      ...toProjectSummary(project, milestones.length, tasks.length),
      milestones: milestones.map(toMilestone),
      tasks: tasks.map((task) =>
        toTask(task, task.handbookItemId ? references.get(task.handbookItemId) ?? null : null),
      ),
    },
  };
}

export async function listMilestones(db: ProjectDb, id: string) {
  await assertProjectExists(db, id);

  const rows = await db
    .select()
    .from(projectMilestones)
    .where(eq(projectMilestones.projectId, id))
    .orderBy(asc(projectMilestones.createdAt));

  return { data: rows.map(toMilestone) };
}

export async function listTasks(db: ProjectDb, id: string, query: ListTasksQuery) {
  await assertProjectExists(db, id);
  if (query.milestoneId) {
    await assertMilestoneInProject(db, id, query.milestoneId);
  }

  const filters: SQL[] = [eq(projectTasks.projectId, id)];
  if (query.milestoneId) filters.push(eq(projectTasks.milestoneId, query.milestoneId));
  if (query.status) filters.push(eq(projectTasks.status, query.status));

  const rows = await db
    .select()
    .from(projectTasks)
    .where(and(...filters))
    .orderBy(asc(projectTasks.createdAt));

  const references = await resolveHandbookReferences(
    db,
    rows.map((row) => row.handbookItemId),
  );

  return {
    data: rows.map((row) =>
      toTask(row, row.handbookItemId ? references.get(row.handbookItemId) ?? null : null),
    ),
  };
}
