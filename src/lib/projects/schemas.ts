// SERVER-ONLY. Skema Projects, disalin apa adanya dari
// server/src/modules/projects/routes.ts (P1, P2, P5, P8 dan mutasi P3/P4/P6/P7).
// Skema task (P9/P10) sengaja tidak ikut.
import { z } from "zod";

export const projectIdParamSchema = z.object({
  projectId: z.string().uuid("Parameter projectId harus UUID yang valid."),
});

export const listProjectsQuerySchema = z
  .object({
    // Schema belum memiliki kolom `stage`; `status` dipakai sebagai label tahap proyek.
    status: z.enum(["Planned", "Active", "Completed", "Archived"]).optional(),
    q: z
      .string()
      .trim()
      .min(1, "Pencarian tidak boleh kosong.")
      .max(200, "Pencarian maksimal 200 karakter.")
      .optional(),
  })
  .strict();

export const listTasksQuerySchema = z
  .object({
    milestoneId: z.string().uuid("Parameter milestoneId harus UUID yang valid.").optional(),
    status: z.enum(["Todo", "In Progress", "Done", "Blocked"]).optional(),
  })
  .strict();

export type ProjectIdParam = z.infer<typeof projectIdParamSchema>;
export type ListProjectsQuery = z.infer<typeof listProjectsQuerySchema>;
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

// C2/OD-008: tanggal disimpan sebagai `date` (YYYY-MM-DD), bukan timestamp.
export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal harus berformat YYYY-MM-DD.")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    return (
      parsed.getUTCFullYear() === year &&
      parsed.getUTCMonth() === month - 1 &&
      parsed.getUTCDate() === day
    );
  }, "Tanggal tidak valid.");

const milestoneStatusSchema = z.enum(["Planned", "In Progress", "Completed"]);

export const createProjectBodySchema = z
  .object({
    name: z.string().trim().min(1, "Nama project wajib diisi.").max(200, "Nama project maksimal 200 karakter."),
    description: z.string().trim().max(2000, "Deskripsi maksimal 2000 karakter.").nullable().optional(),
    // Schema belum memiliki kolom `stage`; `status` dipakai sebagai label tahap proyek.
    status: z.enum(["Planned", "Active", "Completed", "Archived"]).optional(),
  })
  .strict();

export const updateProjectBodySchema = z
  .object({
    name: z.string().trim().min(1, "Nama project wajib diisi.").max(200, "Nama project maksimal 200 karakter.").optional(),
    description: z.string().trim().max(2000, "Deskripsi maksimal 2000 karakter.").nullable().optional(),
    status: z.enum(["Planned", "Active", "Completed", "Archived"]).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined || value.description !== undefined || value.status !== undefined,
    { message: "Minimal satu field harus diubah.", path: ["body"] },
  );

export const milestoneIdParamSchema = z.object({
  projectId: z.string().uuid("Parameter projectId harus UUID yang valid."),
  milestoneId: z.string().uuid("Parameter milestoneId harus UUID yang valid."),
});

export const createMilestoneBodySchema = z
  .object({
    title: z.string().trim().min(1, "Judul milestone wajib diisi.").max(200, "Judul maksimal 200 karakter."),
    targetDate: calendarDateSchema.optional(),
    status: milestoneStatusSchema.optional(),
  })
  .strict();

export const updateMilestoneBodySchema = z
  .object({
    title: z.string().trim().min(1, "Judul milestone wajib diisi.").max(200, "Judul maksimal 200 karakter.").optional(),
    targetDate: calendarDateSchema.nullable().optional(),
    status: milestoneStatusSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined || value.targetDate !== undefined || value.status !== undefined,
    { message: "Minimal satu field harus diubah.", path: ["body"] },
  );

export type CreateProjectBody = z.infer<typeof createProjectBodySchema>;
export type UpdateProjectBody = z.infer<typeof updateProjectBodySchema>;
export type MilestoneIdParam = z.infer<typeof milestoneIdParamSchema>;
export type CreateMilestoneBody = z.infer<typeof createMilestoneBodySchema>;
export type UpdateMilestoneBody = z.infer<typeof updateMilestoneBodySchema>;

export function sanitizeSearchTerm(value: string): string {
  // `%`, `_`, dan `\` adalah wildcard/escape LIKE, bukan operator pencarian.
  return value.replace(/[\\%_]/g, " ").replace(/\s+/g, " ").trim();
}
