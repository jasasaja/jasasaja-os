// SERVER-ONLY. Skema baca Handbook, disalin apa adanya dari
// server/src/modules/handbook/routes.ts (H1–H3, H6). Skema mutasi sengaja tidak ikut.
import { z } from "zod";

export const idParamSchema = z.object({
  id: z.string().uuid("Parameter id harus UUID yang valid."),
});

export const listItemsQuerySchema = z
  .object({
    categoryId: z.string().uuid("Parameter categoryId harus UUID yang valid.").optional(),
    status: z.enum(["Draft", "Approved", "Deprecated"]).optional(),
    q: z
      .string()
      .trim()
      .min(1, "Pencarian tidak boleh kosong.")
      .max(200, "Pencarian maksimal 200 karakter.")
      .optional(),
  })
  .strict();

export type IdParam = z.infer<typeof idParamSchema>;
export type ListItemsQuery = z.infer<typeof listItemsQuerySchema>;

export function sanitizeSearchTerm(value: string): string {
  // `%`, `_`, dan `\` adalah wildcard/escape LIKE, bukan operator pencarian.
  return value.replace(/[\\%_]/g, " ").replace(/\s+/g, " ").trim();
}
