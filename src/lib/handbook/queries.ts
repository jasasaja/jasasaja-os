// SERVER-ONLY. Empat query baca Handbook. `db` SELALU diterima sebagai parameter
// (pool/getDb tetap dipanggil oleh handler), bukan dibuat di dalam modul ini.
import { and, asc, desc, eq, ilike, inArray, or, type SQL } from "drizzle-orm";
import {
  handbookCategories,
  handbookItemVersions,
  handbookItems,
} from "../../../server/src/db/schema/index.ts";
import type { getDb } from "../../../server/src/modules/shared/core/db.ts";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";
import { resolveVersions, toItemSummary, toVersion, toVersionSummary } from "./mappers.ts";
import { sanitizeSearchTerm, type ListItemsQuery } from "./schemas.ts";

type HandbookDb = ReturnType<typeof getDb>["db"];

function itemNotFound(): AppError {
  return new AppError(404, "NOT_FOUND", "Item handbook tidak ditemukan.");
}

export async function listCategories(db: HandbookDb) {
  const rows = await db
    .select()
    .from(handbookCategories)
    .orderBy(asc(handbookCategories.sortOrder), asc(handbookCategories.name));

  return {
    data: rows.map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      sortOrder: row.sortOrder,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  };
}

export async function listItems(db: HandbookDb, query: ListItemsQuery) {
  const filters: SQL[] = [];

  if (query.categoryId) {
    filters.push(eq(handbookItems.categoryId, query.categoryId));
  }

  const term = query.q ? sanitizeSearchTerm(query.q) : "";
  if (term) {
    const pattern = `%${term}%`;
    const match = or(
      ilike(handbookItems.title, pattern),
      ilike(handbookItems.summary, pattern),
    );
    if (match) {
      filters.push(match);
    }
  }

  const items = await db
    .select()
    .from(handbookItems)
    .where(filters.length > 0 ? and(...filters) : undefined)
    .orderBy(asc(handbookItems.createdAt));

  const versionsByItem = new Map<string, (typeof handbookItemVersions.$inferSelect)[]>();
  if (items.length > 0) {
    const versions = await db
      .select()
      .from(handbookItemVersions)
      .where(
        inArray(
          handbookItemVersions.handbookItemId,
          items.map((item) => item.id),
        ),
      )
      .orderBy(asc(handbookItemVersions.version));

    for (const version of versions) {
      const list = versionsByItem.get(version.handbookItemId) ?? [];
      list.push(version);
      versionsByItem.set(version.handbookItemId, list);
    }
  }

  const data = items
    .map((item) => toItemSummary(item, versionsByItem.get(item.id) ?? []))
    .filter((item) => !query.status || item.status === query.status);

  return { data };
}

export async function getItem(db: HandbookDb, id: string) {
  const itemRows = await db
    .select()
    .from(handbookItems)
    .where(eq(handbookItems.id, id))
    .limit(1);

  const item = itemRows[0];
  if (!item) {
    throw itemNotFound();
  }

  const versions = await db
    .select()
    .from(handbookItemVersions)
    .where(eq(handbookItemVersions.handbookItemId, item.id))
    .orderBy(asc(handbookItemVersions.version));

  const { approved, latest } = resolveVersions(versions);
  const display = approved ?? latest;

  return {
    data: {
      id: item.id,
      categoryId: item.categoryId,
      title: item.title,
      summary: item.summary,
      status: display?.status ?? "Draft",
      version: display?.version ?? 0,
      activeVersion: approved ? toVersion(approved) : null,
      latestVersion: latest ? toVersionSummary(latest) : null,
      versions: versions.map(toVersion),
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    },
  };
}

export async function listVersions(db: HandbookDb, id: string) {
  const itemRows = await db
    .select({ id: handbookItems.id })
    .from(handbookItems)
    .where(eq(handbookItems.id, id))
    .limit(1);
  if (!itemRows[0]) {
    throw itemNotFound();
  }

  const versions = await db
    .select()
    .from(handbookItemVersions)
    .where(eq(handbookItemVersions.handbookItemId, id))
    .orderBy(desc(handbookItemVersions.version));

  return { data: versions.map(toVersion) };
}
