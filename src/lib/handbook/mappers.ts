// SERVER-ONLY. Mapper/resolver baca Handbook, disalin apa adanya dari
// server/src/modules/handbook/routes.ts supaya urutan field dan aturan versi identik.
import type {
  handbookItemVersions,
  handbookItems,
} from "../../../server/src/db/schema/index.ts";

type ItemRow = typeof handbookItems.$inferSelect;
type VersionRow = typeof handbookItemVersions.$inferSelect;

export function toVersionSummary(row: VersionRow) {
  return {
    id: row.id,
    version: row.version,
    status: row.status,
    approvedAt: row.approvedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toVersion(row: VersionRow) {
  return {
    ...toVersionSummary(row),
    handbookItemId: row.handbookItemId,
    contentJson: row.contentJson,
    changeNote: row.changeNote,
  };
}

export function resolveVersions(versions: VersionRow[]) {
  let approved: VersionRow | null = null;
  let latest: VersionRow | null = null;

  for (const version of versions) {
    if (!latest || version.version > latest.version) {
      latest = version;
    }
    if (version.status === "Approved" && (!approved || version.version > approved.version)) {
      approved = version;
    }
  }

  return { approved, latest };
}

export function toItemSummary(item: ItemRow, versions: VersionRow[]) {
  const { approved, latest } = resolveVersions(versions);
  const display = approved ?? latest;

  return {
    id: item.id,
    categoryId: item.categoryId,
    title: item.title,
    summary: item.summary,
    // `status`/`version` mengikuti standar aktif bila ada; Draft tidak dipromosikan.
    status: display?.status ?? "Draft",
    version: display?.version ?? 0,
    activeVersion: approved ? toVersionSummary(approved) : null,
    latestVersion: latest ? toVersionSummary(latest) : null,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  };
}
