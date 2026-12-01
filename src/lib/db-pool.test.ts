import assert from "node:assert/strict";
import { test } from "node:test";
import { closeDb, getDb } from "../../server/src/modules/shared/core/db.ts";

const ENV_KEYS = ["DATABASE_URL", "VERCEL_URL", "VERCEL_REGION"] as const;

test("getDb memakai satu pool dan closeDb bekerja di luar Vercel", async () => {
  const savedEnv = new Map(ENV_KEYS.map((key) => [key, process.env[key]]));
  process.env.DATABASE_URL = "postgresql://fake:fake@localhost:5432/fake";
  delete process.env.VERCEL_URL;
  delete process.env.VERCEL_REGION;

  try {
    const first = getDb();
    const second = getDb();

    assert.strictEqual(first, second, "getDb() harus mengembalikan instance yang sama");
    assert.strictEqual(first.pool, second.pool, "getDb() tidak boleh membuat pool kedua");
    assert.strictEqual(first.db, second.db, "Drizzle harus memakai pool yang sama");
    assert.equal(first.pool.options.max, 5, "batas pool harus tetap 5");

    await closeDb();

    const afterClose = getDb();
    assert.notStrictEqual(afterClose, first, "closeDb() harus menghapus koneksi cache");
  } finally {
    await closeDb();
    for (const key of ENV_KEYS) {
      const value = savedEnv.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
