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
import { formatZodDetails, parseFastifyQuery } from "../http/validation.ts";
import { resolveVersions, toItemSummary, toVersion, toVersionSummary } from "./mappers.ts";
import { getItem, listCategories, listItems, listVersions } from "./queries.ts";
import { idParamSchema, listItemsQuerySchema, sanitizeSearchTerm } from "./schemas.ts";

const CAT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const CONTENT = { purpose: [{ type: "paragraph", text: "Tujuan" }] };

function itemRow() {
  return {
    id: ITEM_ID,
    categoryId: CAT_ID,
    title: "Item A",
    summary: "Ringkasan",
    createdAt: CREATED,
    updatedAt: UPDATED,
  };
}

type VersionRow = ReturnType<typeof versionRowBase>;
type VersionOverrides = Omit<Partial<VersionRow>, "status"> & {
  status?: "Draft" | "Approved" | "Deprecated";
};

function versionRow(overrides: VersionOverrides = {}) {
  return { ...versionRowBase(), ...overrides };
}

function versionRowBase() {
  return {
    id: VERSION_ID,
    handbookItemId: ITEM_ID,
    version: 1,
    status: "Draft" as const,
    contentJson: CONTENT,
    changeNote: null,
    approvedAt: null as Date | null,
    createdAt: CREATED,
    updatedAt: UPDATED,
  };
}

test("sanitizeSearchTerm treats LIKE wildcards and escapes as plain separators", () => {
  assert.equal(sanitizeSearchTerm("  Code  Review "), "Code Review");
  assert.equal(sanitizeSearchTerm("50%_off\\x"), "50 off x");
  assert.equal(sanitizeSearchTerm("%_\\"), "");
});

test("resolveVersions: Approved wins; without it the newest version wins", () => {
  const v1 = versionRow({ version: 1, status: "Approved", approvedAt: CREATED });
  const v2 = versionRow({ version: 2, status: "Draft" });
  assert.deepEqual(resolveVersions([v1, v2]), { approved: v1, latest: v2 });

  const v3 = versionRow({ version: 3, status: "Deprecated" });
  assert.deepEqual(resolveVersions([v3, v2]), { approved: null, latest: v3 });
  assert.deepEqual(resolveVersions([]), { approved: null, latest: null });
});

test("mappers preserve Fastify field order and Draft/version-0 fallback", () => {
  assert.deepEqual(toVersionSummary(versionRow()), {
    id: VERSION_ID,
    version: 1,
    status: "Draft",
    approvedAt: null as Date | null,
    createdAt: CREATED,
    updatedAt: UPDATED,
  });
  assert.deepEqual(toVersion(versionRow()), {
    id: VERSION_ID,
    version: 1,
    status: "Draft",
    approvedAt: null as Date | null,
    createdAt: CREATED,
    updatedAt: UPDATED,
    handbookItemId: ITEM_ID,
    contentJson: CONTENT,
    changeNote: null,
  });
  assert.deepEqual(toItemSummary(itemRow(), []), {
    id: ITEM_ID,
    categoryId: CAT_ID,
    title: "Item A",
    summary: "Ringkasan",
    status: "Draft",
    version: 0,
    activeVersion: null,
    latestVersion: null,
    createdAt: CREATED,
    updatedAt: UPDATED,
  });
});

test("read schemas accept valid values and reject invalid ones", () => {
  assert.equal(idParamSchema.parse({ id: ITEM_ID }).id, ITEM_ID);
  assert.equal(idParamSchema.safeParse({ id: "bukan-uuid" }).success, false);
  assert.deepEqual(listItemsQuerySchema.parse({ q: "  review  ", status: "Approved" }), {
    q: "review",
    status: "Approved",
  });
  assert.equal(listItemsQuerySchema.safeParse({ status: "Invalid" }).success, false);
  assert.equal(listItemsQuerySchema.safeParse({ categoryId: "nope" }).success, false);
  assert.equal(listItemsQuerySchema.safeParse({ unknown: "x" }).success, false);
  assert.equal(listItemsQuerySchema.safeParse({ q: [] }).success, false);
});

test("formatZodDetails matches Fastify app.ts (field/rule/message)", () => {
  const invalidId = idParamSchema.safeParse({ id: "nope" });
  assert.equal(invalidId.success, false);
  if (invalidId.success) return;
  assert.deepEqual(formatZodDetails(invalidId.error), [
    {
      field: "id",
      rule: "invalid_format",
      message: "Parameter id harus UUID yang valid.",
    },
  ]);

  const unknownKey = listItemsQuerySchema.safeParse({ "q[]": "abc" });
  assert.equal(unknownKey.success, false);
  if (unknownKey.success) return;
  assert.deepEqual(formatZodDetails(unknownKey.error), [
    { field: "body", rule: "unrecognized_keys", message: 'Unrecognized key: "q[]"' },
  ]);
});

test("parseFastifyQuery mimics Fastify: repeated keys become arrays", () => {
  assert.deepEqual({ ...parseFastifyQuery("status=Draft") }, { status: "Draft" });
  assert.deepEqual({ ...parseFastifyQuery("status=Draft&status=Approved") }, {
    status: ["Draft", "Approved"],
  });
  assert.deepEqual({ ...parseFastifyQuery("q=a+b&q=") }, { q: ["a b", ""] });
  assert.deepEqual({ ...parseFastifyQuery("q[]=abc") }, { "q[]": "abc" });
  assert.deepEqual({ ...parseFastifyQuery("?q=a%26b") }, { q: "a&b" });
});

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

test("listCategories uses the injected db and Fastify ORDER BY", async () => {
  pushQuery({
    pattern: /from "handbook_categories".*order by.*"sort_order" asc.*"name" asc/is,
    rows: [[CAT_ID, "Kategori", "Desc", 1, CREATED, UPDATED]],
  });
  const result = await listCategories(getDb().db);
  assert.deepEqual(result, {
    data: [
      {
        id: CAT_ID,
        name: "Kategori",
        description: "Desc",
        sortOrder: 1,
        createdAt: CREATED,
        updatedAt: UPDATED,
      },
    ],
  });
});

test("listItems filters status in JS after resolving versions", async () => {
  pushQuery({ pattern: /from "handbook_items".*order by.*"created_at" asc/is, rows: [Object.values(itemRow())] });
  pushQuery({
    pattern: /from "handbook_item_versions".*order by.*"version" asc/is,
    rows: [
      Object.values(versionRow({ version: 1, status: "Draft" })),
      Object.values(versionRow({ version: 2, status: "Approved", approvedAt: CREATED })),
    ],
  });
  const result = await listItems(getDb().db, { status: "Approved" });
  assert.equal(result.data.length, 1);
  assert.equal(result.data[0]?.status, "Approved");
  assert.equal(result.data[0]?.version, 2);
  assert.equal(result.data[0]?.activeVersion?.version, 2);
  assert.equal(result.data[0]?.latestVersion?.status, "Approved");
});

test("getItem and listVersions throw the same 404 envelope as Fastify", async () => {
  pushQuery({ pattern: /from "handbook_items".*limit/is, rows: [] });
  await assert.rejects(getItem(getDb().db, ITEM_ID), (error: unknown) => {
    assert.equal((error as { statusCode: number }).statusCode, 404);
    assert.equal((error as { code: string }).code, "NOT_FOUND");
    assert.equal((error as Error).message, "Item handbook tidak ditemukan.");
    return true;
  });

  pushQuery({ pattern: /from "handbook_items".*limit/is, rows: [[ITEM_ID]] });
  pushQuery({ pattern: /from "handbook_item_versions".*order by.*"version" desc/is, rows: [] });
  assert.deepEqual(await listVersions(getDb().db, ITEM_ID), { data: [] });
});
