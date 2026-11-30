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
import { createVersion, approveVersion } from "./mutations.ts";
import {
  approveVersionBodySchema,
  createVersionBodySchema,
} from "./schemas.ts";

const ITEM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const VERSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CREATED = new Date("2026-01-01T00:00:00.000Z");
const UPDATED = new Date("2026-01-02T00:00:00.000Z");
const APPROVED = new Date("2026-01-03T00:00:00.000Z");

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

function versionRow(
  version = 1,
  status = "Draft",
  approvedAt: Date | null = null,
) {
  return [VERSION_ID, ITEM_ID, version, status, content(), null, approvedAt, CREATED, UPDATED];
}

function versionObject(
  version = 1,
  status = "Draft",
  approvedAt: Date | null = null,
) {
  return {
    id: VERSION_ID,
    handbookItemId: ITEM_ID,
    version,
    status,
    contentJson: content(),
    changeNote: null,
    approvedAt,
    createdAt: CREATED,
    updatedAt: UPDATED,
  };
}

type Call = { method: string; args: unknown[] };

// db murni: merekam setiap panggilan builder Drizzle dan mengembalikan baris
// yang ditentukan per jenis operasi, tanpa Postgres.
function recordingDb(options: {
  selects: unknown[][];
  inserts?: unknown[][];
  updates?: unknown[][];
}) {
  const calls: Call[] = [];
  const queues = {
    select: [...options.selects],
    insert: [...(options.inserts ?? [[]])],
    update: [...(options.updates ?? [[], [], []])],
  };

  function chain(rows: unknown[]) {
    const thenable = {
      then: (resolve?: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(rows).then(resolve, reject),
      catch: (reject?: (reason: unknown) => unknown) => Promise.resolve(rows).catch(reject),
      finally: (callback?: () => void) => Promise.resolve(rows).finally(callback),
    };
    return new Proxy(thenable, {
      get(target, property, receiver) {
        if (property in target) return Reflect.get(target, property, receiver);
        if (typeof property === "symbol") return undefined;
        return (...args: unknown[]) => {
          calls.push({ method: String(property), args });
          return receiver;
        };
      },
    });
  }

  function next(type: keyof typeof queues) {
    const rows = queues[type].shift() ?? [];
    return chain(rows);
  }

  const tx = {
    select: (...args: unknown[]) => {
      calls.push({ method: "select", args });
      return next("select");
    },
    insert: (...args: unknown[]) => {
      calls.push({ method: "insert", args });
      return next("insert");
    },
    update: (...args: unknown[]) => {
      calls.push({ method: "update", args });
      return next("update");
    },
  };
  const db = {
    transaction: async (fn: (transaction: typeof tx) => Promise<unknown>) => fn(tx),
  };
  return { db, calls };
}

before(() => {
  installDbMock();
});

afterEach(() => {
  try {
    assertDbMockDone();
  } finally {
    resetDbMock();
  }
});

after(async () => {
  await teardownDbMock();
});

test("skema H7/H8 menerima body valid dan menolak body invalid", () => {
  const validVersion = { contentJson: content(), changeNote: "  catatan  " };
  assert.deepEqual(createVersionBodySchema.parse(validVersion), {
    contentJson: content(),
    changeNote: "catatan",
  });
  assert.equal(createVersionBodySchema.safeParse({ contentJson: { purpose: [] } }).success, false);
  assert.equal(createVersionBodySchema.safeParse({ contentJson: content(), changeNote: "a".repeat(501) }).success, false);
  assert.equal(createVersionBodySchema.safeParse({ contentJson: content(), unknown: 1 }).success, false);
  assert.equal(createVersionBodySchema.safeParse({}).success, false);

  assert.deepEqual(approveVersionBodySchema.parse({ versionId: VERSION_ID }), { versionId: VERSION_ID });
  assert.equal(approveVersionBodySchema.safeParse({ versionId: "bukan-uuid" }).success, false);
  assert.equal(approveVersionBodySchema.safeParse({ version: 2 }).success, false);
  assert.equal(approveVersionBodySchema.safeParse({ versionId: VERSION_ID, extra: true }).success, false);
  assert.equal(approveVersionBodySchema.safeParse({}).success, false);
});

test("createVersion: urutan SQL lock item -> max -> insert -> update item", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /coalesce\(max\("version"\), 0\) from "handbook_item_versions"/is,
    rows: [[4]],
  });
  pushQuery({ pattern: /insert into "handbook_item_versions".*returning/is, rows: [versionRow(5)] });
  pushQuery({ pattern: /update "handbook_items" set "updated_at" = now\(\)/is, rows: [] });

  const result = await createVersion(
    getDb().db,
    ITEM_ID,
    createVersionBodySchema.parse({ contentJson: content() }),
  );

  assert.equal(result.data.version, 5);
  assert.equal(result.data.status, "Draft");
  assert.equal(result.data.handbookItemId, ITEM_ID);
  assert.deepEqual(Object.keys(result.data), [
    "id", "version", "status", "approvedAt", "createdAt", "updatedAt",
    "handbookItemId", "contentJson", "changeNote",
  ]);
});

test("createVersion: nomor versi yang disisipkan adalah max + 1", async () => {
  const { db, calls } = recordingDb({
    selects: [[{ id: ITEM_ID }], [{ maxVersion: 7 }]],
    inserts: [[versionObject(8)]],
    updates: [[]],
  });

  await createVersion(
    db as never,
    ITEM_ID,
    createVersionBodySchema.parse({ contentJson: content() }),
  );

  assert.deepEqual(calls.map((call) => call.method), [
    "select", "from", "where", "limit", "for",
    "select", "from", "where",
    "insert", "values", "returning",
    "update", "set", "where",
  ]);
  const values = calls.find((call) => call.method === "values")?.args[0] as {
    version: number;
    status: string;
    changeNote?: string;
  };
  assert.equal(values.version, 8);
  assert.equal(values.status, "Draft");
  assert.equal(values.changeNote, undefined);
});

test("createVersion: item tidak ada -> 404 tanpa query lanjutan", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [],
  });

  await assert.rejects(
    createVersion(getDb().db, ITEM_ID, createVersionBodySchema.parse({ contentJson: content() })),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.code, "NOT_FOUND");
      assert.equal(appError.message, "Item handbook tidak ditemukan.");
      return true;
    },
  );
});

test("approveVersion: urutan SQL deprecate sebelum approve, lalu update item", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/is,
    rows: [versionRow(2, "Draft")],
  });
  pushQuery({ pattern: /update "handbook_item_versions" set .*<>/is, rows: [] });
  pushQuery({
    pattern: /update "handbook_item_versions" set .*"approved_at" = now\(\).*returning/is,
    rows: [versionRow(2, "Approved", APPROVED)],
  });
  pushQuery({ pattern: /update "handbook_items" set "updated_at" = now\(\)/is, rows: [] });

  const result = await approveVersion(
    getDb().db,
    ITEM_ID,
    approveVersionBodySchema.parse({ versionId: VERSION_ID }),
  );

  assert.equal(result.data.status, "Approved");
  assert.equal(result.data.approvedAt, APPROVED);
  assert.equal(result.data.version, 2);
});

test("approveVersion: target bukan Draft -> 409 tanpa UPDATE", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/is,
    rows: [versionRow(2, "Deprecated")],
  });

  await assert.rejects(
    approveVersion(getDb().db, ITEM_ID, approveVersionBodySchema.parse({ versionId: VERSION_ID })),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 409);
      assert.equal(appError.code, "CONFLICT");
      assert.equal(appError.message, "Hanya versi Draft yang dapat disetujui.");
      return true;
    },
  );
});

test("approveVersion: versi tidak ada pada item -> 404", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [[ITEM_ID]],
  });
  pushQuery({
    pattern: /select .*from "handbook_item_versions" where .*"handbook_item_versions"\."id" = \$1.*limit \$3/is,
    rows: [],
  });

  await assert.rejects(
    approveVersion(getDb().db, ITEM_ID, approveVersionBodySchema.parse({ versionId: VERSION_ID })),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.code, "NOT_FOUND");
      assert.equal(appError.message, "Versi handbook tidak ditemukan pada item ini.");
      return true;
    },
  );
});

test("approveVersion: item tidak ada -> 404 tanpa query versi", async () => {
  pushQuery({
    pattern: /select "id" from "handbook_items" where "handbook_items"\."id" = \$1 limit \$2 for update/is,
    rows: [],
  });

  await assert.rejects(
    approveVersion(getDb().db, ITEM_ID, approveVersionBodySchema.parse({ versionId: VERSION_ID })),
    (error: unknown) => {
      const appError = error as { statusCode: number; code: string; message: string };
      assert.equal(appError.statusCode, 404);
      assert.equal(appError.message, "Item handbook tidak ditemukan.");
      return true;
    },
  );
});
