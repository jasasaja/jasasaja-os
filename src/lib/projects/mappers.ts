// SERVER-ONLY. Mapper baca Projects, disalin apa adanya dari
// server/src/modules/projects/routes.ts supaya urutan field identik. Aturan versi
// Handbook TIDAK disalin: resolveVersions dari Slice 2.1 jadi satu sumber kebenaran.
import type {
  handbookItems,
  handbookItemVersions,
  projectMilestones,
  projectTasks,
  projects,
} from "../../../server/src/db/schema/index.ts";
import { resolveVersions } from "../handbook/mappers.ts";

type ProjectRow = typeof projects.$inferSelect;
type MilestoneRow = typeof projectMilestones.$inferSelect;
type TaskRow = typeof projectTasks.$inferSelect;
type HandbookItemRow = typeof handbookItems.$inferSelect;
type HandbookVersionRow = typeof handbookItemVersions.$inferSelect;

export function toDateString(value: Date | null): string | null {
  if (!value) return null;
  return value.toISOString().slice(0, 10);
}

export function toProjectSummary(row: ProjectRow, milestoneCount: number, taskCount: number) {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    status: row.status,
    milestoneCount,
    taskCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toMilestone(row: MilestoneRow) {
  return {
    id: row.id,
    projectId: row.projectId,
    title: row.title,
    targetDate: toDateString(row.targetDate),
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function resolveHandbookReference(
  item: HandbookItemRow,
  versions: HandbookVersionRow[],
) {
  const { approved, latest } = resolveVersions(versions);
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

export type HandbookReference = ReturnType<typeof resolveHandbookReference>;

export function toTask(row: TaskRow, handbookReference: HandbookReference | null) {
  return {
    id: row.id,
    projectId: row.projectId,
    milestoneId: row.milestoneId,
    title: row.title,
    description: row.description,
    status: row.status,
    dueDate: toDateString(row.dueDate),
    // Referensi lintas modul tetap berupa ID eksplisit. Learning sengaja tidak di-resolve.
    handbookItemId: row.handbookItemId,
    handbookItem: handbookReference,
    lessonId: row.lessonId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
