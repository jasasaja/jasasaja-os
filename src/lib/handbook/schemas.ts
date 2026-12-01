// SERVER-ONLY. Skema baca Handbook (H1–H3, H6) dan skema mutasi (H4/H5/H7/H8),
// disalin apa adanya dari server/src/modules/handbook/routes.ts.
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

// SERVER-ONLY. Skema mutasi H4/H5/H7/H8, disalin apa adanya dari
// server/src/modules/handbook/routes.ts.
export const handbookBlockSchema = z.object({
  type: z.string().trim().min(1, "Block type wajib diisi.").max(100, "Block type terlalu panjang."),
}).passthrough();

export const sectionBlocksSchema = z.array(handbookBlockSchema);

export const provenanceLabelSchema = z.enum([
  "Source Material",
  "Indonesian Explanation",
  "AI-generated Explanation",
  "JASASAJA Supplement",
  "Personal Note",
]);

export const handbookContentJsonSchema = z
  .object({
    purpose: sectionBlocksSchema,
    whenToUse: sectionBlocksSchema,
    procedure: sectionBlocksSchema,
    checklist: sectionBlocksSchema,
    templates: sectionBlocksSchema,
    deliverables: sectionBlocksSchema,
    provenance: z
      .object({
        labels: z.array(provenanceLabelSchema).min(1, "Minimal satu label provenance wajib diisi."),
        sourceUrl: z.string().trim().max(2000, "URL sumber terlalu panjang.").optional(),
        sourceTitle: z.string().trim().max(300, "Judul sumber terlalu panjang.").optional(),
        retrievalDate: z.string().trim().max(50, "Tanggal retrieval terlalu panjang.").optional(),
        lastReviewedDate: z.string().trim().max(50, "Tanggal tinjauan terlalu panjang.").optional(),
      })
      .strict(),
  })
  .strict();

export const createItemBodySchema = z
  .object({
    categoryId: z.string().uuid("Category ID harus UUID yang valid.").nullable().optional(),
    title: z.string().trim().min(1, "Judul wajib diisi.").max(200, "Judul maksimal 200 karakter."),
    summary: z.string().trim().max(2000, "Ringkasan maksimal 2000 karakter.").optional(),
    contentJson: handbookContentJsonSchema,
    changeNote: z.string().trim().max(500, "Change note maksimal 500 karakter.").optional(),
  })
  .strict();

export const updateItemBodySchema = z
  .object({
    title: z.string().trim().min(1, "Judul wajib diisi.").max(200, "Judul maksimal 200 karakter.").optional(),
    summary: z.string().trim().max(2000, "Ringkasan maksimal 2000 karakter.").nullable().optional(),
    categoryId: z.string().uuid("Category ID harus UUID yang valid.").nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined || value.summary !== undefined || value.categoryId !== undefined,
    { message: "Minimal satu field harus diubah.", path: ["body"] },
  );

// H7: konten baru selalu dibuat sebagai versi Draft append-only.
export const createVersionBodySchema = z
  .object({
    contentJson: handbookContentJsonSchema,
    changeNote: z.string().trim().max(500, "Change note maksimal 500 karakter.").optional(),
  })
  .strict();

// H8: approve menargetkan ID versi (UUID), bukan nomor versi.
export const approveVersionBodySchema = z
  .object({
    versionId: z.string().uuid("Version ID harus UUID yang valid."),
  })
  .strict();

export type HandbookBlock = z.infer<typeof handbookBlockSchema>;
export type SectionBlocks = z.infer<typeof sectionBlocksSchema>;
export type ProvenanceLabel = z.infer<typeof provenanceLabelSchema>;
export type HandbookContentJson = z.infer<typeof handbookContentJsonSchema>;
export type CreateItemBody = z.infer<typeof createItemBodySchema>;
export type UpdateItemBody = z.infer<typeof updateItemBodySchema>;
export type CreateVersionBody = z.infer<typeof createVersionBodySchema>;
export type ApproveVersionBody = z.infer<typeof approveVersionBodySchema>;
