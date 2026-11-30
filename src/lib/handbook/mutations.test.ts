import assert from "node:assert/strict";
import test, { after, afterEach, before } from "node:test";
import { getDb } from "../../../server/src/modules/shared/core/db.ts";
import {
  assertDbMockDone,
  installDbMock,
  pushQuery,
  resetDbMock,
  teardownDbMock,
} from "../../../server/src/test/db-mock.ts";
import { formatZodDetails } from "../http/validation.ts";
import { createItem, updateItemMetadata } from "./mutations.ts";
import { createItemBodySchema, updateItemBodySchema } from "./schemas.ts";

const CAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");

function content() {
  return {
    purpose: [],
    whenToUse: [],
    procedure: [{ type: "paragraph", text: "Langkah" }],
    checklist: [],
    templates: [],
    deliverables: [],
    provenance: { labels: ["JASASAJA Supplement"] as const },
  };
}

function validCreate(overrides: Record<string, unknown> = {}) {
  return {
    categoryId: CAT_ID,
    title: "Item A",
    summary: "Ringkasan",
    contentJson: content(),
    ...overrides,
  };
}

function itemRow(
  id = ITEM_ID,
  categoryId = CAT_ID,
  title = "Item A",
  summary = "Ringkasan",
  updatedAt = UPDATED,
) {
  return [id, categoryId, title, summary, CREATED, updatedAt];
}

function versionRow() {
  return [VERSION_ID, ITEM_ID, 1, "Draft", content(), null, null, CREATED, UPDATED];
}

before(() => {
  installDbMock();
});

afterEach(() => {
  assertDbMockDone();
  resetDbMock();
});

after(async () => {
  await teardownDbMock();
});

test("createItemBodySchema: valid body accepted; invalid content, length, and keys rejected", () => {
  assert.deepEqual(createItemBodySchema.parse(validCreate()), validCreate());
  assert.equal(createItemBodySchema.safeParse(validCreate({ contentJson: { purpose: [] } })).success, false);
  assert.equal(createItemBodySchema.safeParse(validCreate({ title: "   " })).success, false);
  assert.equal(createItemBodySchema.safeParse(validCreate({ title: "a".repeat(201) })).success, false);
  assert.equal(createItemBodySchema.safeParse(validCreate({ summary: "a".repeat(2001) })).success, false);
  assert.equal(createItemBodySchema.safeParse(validCreate({ changeNote: "a".repeat(501) })).success, false);
  assert.equal(createItemBodySchema.safeParse(validCreate({ unknown: "x" })).success, false);
});

test("updateItemBodySchema: metadata-only, trimmed, non-empty, and strict", () => {
  assert.deepEqual(updateItemBodySchema.parse({ title: "  Judul  ", summary: "  s  " }), {
    title: "Judul",
    summary: "s",
  });
  assert.equal(updateItemBodySchema.safeParse({ categoryId: null }).success, true);
  assert.equal(updateItemBodySchema.safeParse({ title: "" }).success, false);
  assert.equal(updateItemBodySchema.safeParse({ title: "a".repeat(201) }).success, false);
  assert.equal(updateItemBodySchema.safeParse({ summary: "a".repeat(2001) }).success, false);
  assert.equal(updateItemBodySchema.safeParse({ categoryId: "nope" }).success, false);
  assert.equal(updateItemBodySchema.safeParse({ contentJson: content() }).success, false);
  assert.equal(updateItemBodySchema.safeParse({ unknown: "x" }).success, false);

  const empty = updateItemBodySchema.safeParse({});
  assert.equal(empty.success, false);
  if (!empty.success) {
    assert.deepEqual(formatZodDetails(empty.error), [
      { field: "body", rule: "custom", message: "Minimal satu field harus diubah." },
    ]);
  }
});

test("createItem: category lookup then item and Draft v1 inserts inside one transaction", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_categories" where "handbook_categories"\."id" = \$1 limit \$2/is,
    rows: [[CAT_ID]],
  });
  pushQuery({ pattern: /insert into "handbook_items".*now\(\).*returning/is, rows: [itemRow()] });
  pushQuery({ pattern: /insert into "handbook_item_versions".*now\(\).*returning/is, rows: [versionRow()] });

  const result = await createItem(getDb().db, createItemBodySchema.parse(validCreate()));

  assert.deepEqual(Object.keys(result.data), [
    "id",
    "categoryId",
    "title",
    "summary",
    "createdAt",
    "updatedAt",
    "initialVersion",
  ]);
  assert.deepEqual(Object.keys(result.data.initialVersion), [
    "id",
    "version",
    "status",
    "approvedAt",
    "createdAt",
    "updatedAt",
    "handbookItemId",
    "contentJson",
    "changeNote",
  ]);
  assert.equal(result.data.id, ITEM_ID);
  assert.equal(result.data.initialVersion.version, 1);
  assert.equal(result.data.initialVersion.status, "Draft");
  assert.equal(result.data.initialVersion.handbookItemId, ITEM_ID);
});

test("createItem: missing category throws 404 without any INSERT", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_categories" where "handbook_categories"\."id" = \$1 limit \$2/is,
    rows: [],
  });

  await assert.rejects(
    createItem(getDb().db, createItemBodySchema.parse(validCreate())),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.code, "NOT_FOUND");
      assert.equal(appError.message, "Kategori handbook tidak ditemukan.");
      return true;
    },
  );
});

test("updateItemMetadata: partial body skips category lookup and updates only changed fields", async () => {
  pushQuery({
    pattern: /update "handbook_items" set "title" = \$1, "updated_at" = now\(\) where "handbook_items"\."id" = \$2 returning/is,
    rows: [itemRow(ITEM_ID, CAT_ID, "Judul Baru")],
  });

  const result = await updateItemMetadata(getDb().db, ITEM_ID, { title: "Judul Baru" });

  assert.deepEqual(Object.keys(result.data), [
    "id",
    "categoryId",
    "title",
    "summary",
    "createdAt",
    "updatedAt",
  ]);
  assert.equal(result.data.title, "Judul Baru");
  assert.equal(result.data.summary, "Ringkasan");
});

test("updateItemMetadata: categoryId is checked before UPDATE and written when present", async () => {
  pushQuery({ pattern: /from "handbook_categories"/is, rows: [[CAT_ID]] });
  pushQuery({
    pattern: /update "handbook_items" set .*"category_id" = \$\d+.*where "handbook_items"\."id" = \$\d+ returning/is,
    rows: [itemRow(ITEM_ID, CAT_ID, "Judul", "Ringkasan Baru", new Date("2026-01-03T00:00:00.000Z"))],
  });

  const result = await updateItemMetadata(getDb().db, ITEM_ID, {
    title: "Judul",
    summary: "Ringkasan Baru",
    categoryId: CAT_ID,
  });

  assert.equal(result.data.categoryId, CAT_ID);
  assert.equal(result.data.title, "Judul");
});

test("updateItemMetadata: missing item throws 404 after UPDATE", async () => {
  pushQuery({ pattern: /update "handbook_items"/is, rows: [] });

  await assert.rejects(
    updateItemMetadata(getDb().db, ITEM_ID, { title: "Judul" }),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.code, "NOT_FOUND");
      assert.equal(appError.message, "Item handbook tidak ditemukan.");
      return true;
    },
  );
});

test("updateItemMetadata: missing category throws 404 before UPDATE", async () => {
  pushQuery({ pattern: /from "handbook_categories"/is, rows: [] });

  await assert.rejects(
    updateItemMetadata(getDb().db, ITEM_ID, { categoryId: CAT_ID }),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.code, "NOT_FOUND");
      assert.equal(appError.message, "Kategori handbook tidak ditemukan.");
      return true;
    },
  );
});
