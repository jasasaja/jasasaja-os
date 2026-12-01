// SERVER-ONLY. Mutasi project dan milestone (P3/P4/P6/P7), disalin apa adanya dari
// server/src/modules/projects/routes.ts. `db` SELALU diterima sebagai parameter;
// mappers/queries yang sudah ada dipakai ulang, bukan diduplikasi. Tidak ada transaksi.
import { and, eq, sql } from "drizzle-orm";
import { projectMilestones, projects } from "../../../server/src/db/schema/index.ts";
import type { getDb } from "../../../server/src/modules/shared/core/db.ts";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";
import { toMilestone, toProjectSummary } from "./mappers.ts";
import { assertMilestoneInProject, assertProjectExists, countProjectChildren } from "./queries.ts";
import type {
  CreateMilestoneBody,
  CreateProjectBody,
  UpdateMilestoneBody,
  UpdateProjectBody,
} from "./schemas.ts";

type ProjectDb = ReturnType<typeof getDb>["db"];

// C2/OD-008: kolom `date` hanya ditulis lewat Drizzle dengan sentinel UTC ini.
function toDateValue(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export async function createProject(db: ProjectDb, body: CreateProjectBody) {
  const rows = await db
    .insert(projects)
    .values({
      name: body.name,
      description: body.description ?? null,
      status: body.status ?? "Planned",
      createdAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .returning();

  // Project baru belum memiliki milestone/task; turunan dikelola di P3.3.
  return { data: toProjectSummary(rows[0], 0, 0) };
}

export async function updateProject(
  db: ProjectDb,
  projectId: string,
  body: UpdateProjectBody,
) {
  const updates: Record<string, unknown> = {
    updatedAt: sql`now()`,
  };
  if (body.name !== undefined) updates.name = body.name;
  if (body.description !== undefined) updates.description = body.description;
  if (body.status !== undefined) updates.status = body.status;

  const rows = await db
    .update(projects)
    .set(updates)
    .where(eq(projects.id, projectId))
    .returning();

  const updated = rows[0];
  if (!updated) {
    throw new AppError(404, "NOT_FOUND", "Project tidak ditemukan.");
  }

  const counts = await countProjectChildren(db, updated.id);
  return { data: toProjectSummary(updated, counts.milestoneCount, counts.taskCount) };
}

export async function createMilestone(
  db: ProjectDb,
  projectId: string,
  body: CreateMilestoneBody,
) {
  await assertProjectExists(db, projectId);

  const rows = await db
    .insert(projectMilestones)
    .values({
      projectId,
      title: body.title,
      targetDate: body.targetDate ? toDateValue(body.targetDate) : null,
      status: body.status ?? "Planned",
      createdAt: sql`now()`,
      updatedAt: sql`now()`,
    })
    .returning();

  return { data: toMilestone(rows[0]) };
}

export async function updateMilestone(
  db: ProjectDb,
  projectId: string,
  milestoneId: string,
  body: UpdateMilestoneBody,
) {
  await assertProjectExists(db, projectId);
  await assertMilestoneInProject(db, projectId, milestoneId);

  const updates: Record<string, unknown> = {
    updatedAt: sql`now()`,
  };
  if (body.title !== undefined) updates.title = body.title;
  if (body.targetDate !== undefined) {
    updates.targetDate = body.targetDate === null ? null : toDateValue(body.targetDate);
  }
  if (body.status !== undefined) updates.status = body.status;

  const rows = await db
    .update(projectMilestones)
    .set(updates)
    .where(
      and(
        eq(projectMilestones.id, milestoneId),
        eq(projectMilestones.projectId, projectId),
      ),
    )
    .returning();

  const updated = rows[0];
  if (!updated) {
    throw new AppError(404, "NOT_FOUND", "Milestone tidak ditemukan pada project ini.");
  }
  return { data: toMilestone(updated) };
}
