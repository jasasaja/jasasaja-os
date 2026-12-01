// SERVER-ONLY. Mutasi Handbook (H4/H5/H7/H8), disalin apa adanya dari
// server/src/modules/handbook/routes.ts. `db` SELALU diterima sebagai parameter.
import { and, eq, sql } from "drizzle-orm";
import {
  handbookCategories,
  handbookItemVersions,
  handbookItems,
} from "../../../server/src/db/schema/index.ts";
import type { getDb } from "../../../server/src/modules/shared/core/db.ts";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";
import { toVersion } from "./mappers.ts";
import type {
  ApproveVersionBody,
  CreateItemBody,
  CreateVersionBody,
  UpdateItemBody,
} from "./schemas.ts";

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

// H7: kunci baris item agar penomoran versi tetap monoton bila ada dua request
// bersamaan. Urutan statement mengikuti Fastify persis.
export async function createVersion(
  db: HandbookDb,
  id: string,
  body: CreateVersionBody,
) {
  const version = await db.transaction(async (tx) => {
    const itemRows = await tx
      .select({ id: handbookItems.id })
      .from(handbookItems)
      .where(eq(handbookItems.id, id))
      .limit(1)
      .for("update");
    if (!itemRows[0]) {
      throw new AppError(404, "NOT_FOUND", "Item handbook tidak ditemukan.");
    }

    const maxRows = await tx
      .select({ maxVersion: sql<number>`coalesce(max(${handbookItemVersions.version}), 0)` })
      .from(handbookItemVersions)
      .where(eq(handbookItemVersions.handbookItemId, id));

    const nextVersion = Number(maxRows[0]?.maxVersion ?? 0) + 1;

    const rows = await tx
      .insert(handbookItemVersions)
      .values({
        handbookItemId: id,
        version: nextVersion,
        status: "Draft",
        contentJson: body.contentJson,
        changeNote: body.changeNote,
        createdAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .returning();

    await tx
      .update(handbookItems)
      .set({ updatedAt: sql`now()` })
      .where(eq(handbookItems.id, id));

    return rows[0];
  });

  return { data: toVersion(version) };
}

// H8: lock item menyerialkan approval; partial unique index di migrasi menjadi
// backstop jika ada writer lain di luar endpoint ini.
export async function approveVersion(
  db: HandbookDb,
  id: string,
  body: ApproveVersionBody,
) {
  const approved = await db.transaction(async (tx) => {
    const itemRows = await tx
      .select({ id: handbookItems.id })
      .from(handbookItems)
      .where(eq(handbookItems.id, id))
      .limit(1)
      .for("update");
    if (!itemRows[0]) {
      throw new AppError(404, "NOT_FOUND", "Item handbook tidak ditemukan.");
    }

    const targetRows = await tx
      .select()
      .from(handbookItemVersions)
      .where(
        and(
          eq(handbookItemVersions.id, body.versionId),
          eq(handbookItemVersions.handbookItemId, id),
        ),
      )
      .limit(1);
    const target = targetRows[0];
    if (!target) {
      throw new AppError(404, "NOT_FOUND", "Versi handbook tidak ditemukan pada item ini.");
    }
    if (target.status !== "Draft") {
      throw new AppError(409, "CONFLICT", "Hanya versi Draft yang dapat disetujui.");
    }

    // Turunkan standar lama lebih dulu agar partial unique index tidak bentrok.
    await tx
      .update(handbookItemVersions)
      .set({ status: "Deprecated", updatedAt: sql`now()` })
      .where(
        and(
          eq(handbookItemVersions.handbookItemId, id),
          eq(handbookItemVersions.status, "Approved"),
          sql`${handbookItemVersions.id} <> ${body.versionId}`,
        ),
      );

    const rows = await tx
      .update(handbookItemVersions)
      .set({
        status: "Approved",
        approvedAt: sql`now()`,
        updatedAt: sql`now()`,
      })
      .where(eq(handbookItemVersions.id, body.versionId))
      .returning();

    await tx
      .update(handbookItems)
      .set({ updatedAt: sql`now()` })
      .where(eq(handbookItems.id, id));

    return rows[0];
  });

  return { data: toVersion(approved) };
}
