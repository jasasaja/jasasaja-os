// SERVER-ONLY. Skema baca Projects, disalin apa adanya dari
// server/src/modules/projects/routes.ts (P1, P2, P5, P8). Skema mutasi sengaja tidak ikut.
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

export function sanitizeSearchTerm(value: string): string {
  // `%`, `_`, dan `\` adalah wildcard/escape LIKE, bukan operator pencarian.
  return value.replace(/[\\%_]/g, " ").replace(/\s+/g, " ").trim();
}
