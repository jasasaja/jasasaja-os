// SERVER-ONLY. Mutasi H4/H5, disalin apa adanya dari
// server/src/modules/handbook/routes.ts. `db` SELALU diterima sebagai parameter.
import { eq, sql } from "drizzle-orm";
import {
  handbookCategories,
  handbookItemVersions,
  handbookItems,
} from "../../../server/src/db/schema/index.ts";
import type { getDb } from "../../../server/src/modules/shared/core/db.ts";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";
import { toVersion } from "./mappers.ts";
import type { CreateItemBody, UpdateItemBody } from "./schemas.ts";

type HandbookDb = ReturnType<typeof getDb>["db"];

async function assertCategoryExists(
  db: HandbookDb,
  categoryId: string | null | undefined,
): Promise<void> {
  if (!categoryId) return;

  const rows = await db
    .select({ id: handbookCategories.id })
    .from(handbookCategories)
    .where(eq(handbookCategories.id, categoryId))
    .limit(1);

  if (!rows[0]) {
    throw new AppError(404, "NOT_FOUND", "Kategori handbook tidak ditemukan.");
  }
}

export async function createItem(db: HandbookDb, body: CreateItemBody) {
  await assertCategoryExists(db, body.categoryId);

  const result = await db.transaction(async (tx) => {
    const itemRows = await tx
      .insert(handbookItems)
      .values({
        categoryId: body.categoryId,
        title: body.title,
        summary: body.summary,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .returning();

    const item = itemRows[0];

    const versionRows = await tx
      .insert(handbookItemVersions)
      .values({
        handbookItemId: item.id,
        version: 1,
        status: "Draft",
        contentJson: body.contentJson,
        changeNote: body.changeNote,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .returning();

    return { item, version: versionRows[0] };
  });

  return {
    data: {
      id: result.item.id,
      categoryId: result.item.categoryId,
      title: result.item.title,
      summary: result.item.summary,
      createdAt: result.item.createdAt,
      updatedAt: result.item.updatedAt,
      initialVersion: toVersion(result.version),
    },
  };
}

export async function updateItemMetadata(
  db: HandbookDb,
  id: string,
  body: UpdateItemBody,
) {
  await assertCategoryExists(db, body.categoryId);

  const updates: Record<string, unknown> = {
    updatedAt: sql`now()`,
  };
  if (body.title !== undefined) updates.title = body.title;
  if (body.summary !== undefined) updates.summary = body.summary;
  if (body.categoryId !== undefined) updates.categoryId = body.categoryId;

  const rows = await db
    .update(handbookItems)
    .set(updates)
    .where(eq(handbookItems.id, id))
    .returning({
      id: handbookItems.id,
      categoryId: handbookItems.categoryId,
      title: handbookItems.title,
      summary: handbookItems.summary,
      createdAt: handbookItems.createdAt,
      updatedAt: handbookItems.updatedAt,
    });

  const updated = rows[0];
  if (!updated) {
    throw new AppError(404, "NOT_FOUND", "Item handbook tidak ditemukan.");
  }

  return { data: updated };
}
