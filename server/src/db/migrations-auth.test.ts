import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import pg from "pg";

const { Client } = pg;

const MIGRATIONS_DIR = path.resolve(process.cwd(), "server/src/db/migrations");
const AUTH_TABLES = new Set(["user", "session", "account", "verification"]);
const EXISTING_TABLES = new Set([
  "sessions",
  "learning_paths",
  "lessons",
  "lesson_versions",
  "lesson_progress",
  "handbook_categories",
  "handbook_items",
  "handbook_item_versions",
  "projects",
  "project_milestones",
  "project_tasks",
]);

const ADMIN_DB_URL =
  process.env.IT_ADMIN_DATABASE_URL?.trim() ||
  "postgresql://jasasaja:jasasaja_dev_local@localhost:5433/postgres";
const SCRATCH_DB_NAME = process.env.IT_AUTH_SCRATCH_DB_NAME?.trim() || "jasasaja_os_auth_migration_test";

function scratchDbUrl(): string {
  const u = new URL(ADMIN_DB_URL);
  u.pathname = `/${SCRATCH_DB_NAME}`;
  return u.toString();
}

function statements(): Array<{ file: string; sql: string }> {
  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^0002_.*\.sql$/.test(f)).sort();
  assert.equal(files.length, 1, "expected exactly one 0002_* migration");
  const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, files[0]!), "utf8");
  return raw
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((sql) => ({ file: files[0]!, sql }));
}

function targetTable(sql: string): string | undefined {
  const altered = sql.match(
    /\b(?:ALTER|DROP)\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?(?:"?public"\s*\.\s*)?"?([A-Za-z_][\w]*)"?/i,
  );
  if (altered) return altered[1];
  const renamed = sql.match(
    /\bRENAME\s+(?:TABLE\s+)?(?:"?public"\s*\.\s*)?"?([A-Za-z_][\w]*)"?\s+TO\s+/i,
  );
  return renamed?.[1];
}

test("0002 migration is additive: no ALTER/DROP/RENAME on existing (non-auth) tables", () => {
  const all = statements();
  assert.ok(all.length >= 4, "expected at least four statements in 0002");

  for (const { file, sql } of all) {
    const target = targetTable(sql);
    if (target) {
      assert.ok(
        AUTH_TABLES.has(target),
        `${file} must not ALTER/DROP/RENAME existing table "${target}"`,
      );
    }
    const created = sql.match(/\bCREATE\s+TABLE\s+(?:"?public"\s*\.\s*)?"?([A-Za-z_][\w]*)"?/i);
    if (created) {
      assert.ok(AUTH_TABLES.has(created[1]!), `${file} creates unexpected table "${created[1]}"`);
    }
  }

  const createdTables = new Set(
    all.map(({ sql }) => sql.match(/\bCREATE\s+TABLE\s+(?:"?public"\s*\.\s*)?"?([A-Za-z_][\w]*)"?/i)?.[1]).filter(Boolean),
  );
  for (const table of AUTH_TABLES) assert.ok(createdTables.has(table), `missing CREATE TABLE "${table}"`);
  for (const table of EXISTING_TABLES) assert.ok(!createdTables.has(table), `existing table "${table}" must not be recreated`);

  const timestampSql = all.map(({ sql }) => sql).join("\n");
  assert.match(timestampSql, /timestamp with time zone/, "auth timestamps must be timestamptz (ADR-009 exception)");
});

async function adminQuery(sql: string, params?: unknown[]) {
  const client = new Client({ connectionString: ADMIN_DB_URL });
  await client.connect();
  try {
    return await client.query(sql, params);
  } finally {
    await client.end();
  }
}

async function canConnect(): Promise<boolean> {
  const client = new Client({ connectionString: ADMIN_DB_URL, connectionTimeoutMillis: 2000 });
  try {
    await client.connect();
    await client.query("SELECT 1");
    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

async function recreateScratchDb(): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [SCRATCH_DB_NAME],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}"`);
  await adminQuery(`CREATE DATABASE "${SCRATCH_DB_NAME}"`);
}

async function dropScratchDb(): Promise<void> {
  await adminQuery(
    `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [SCRATCH_DB_NAME],
  );
  await adminQuery(`DROP DATABASE IF EXISTS "${SCRATCH_DB_NAME}"`);
}

// Same harness pattern as integration-handbook-project.db.test.ts, but a separate DB name
// so the two files can run concurrently without dropping each other's scratch database.
async function applyMigrations(): Promise<void> {
  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const client = new Client({ connectionString: scratchDbUrl() });
  await client.connect();
  try {
    for (const file of files) {
      const raw = fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8");
      for (const stmt of raw.split("--> statement-breakpoint").map((s) => s.trim()).filter(Boolean)) {
        await client.query(stmt);
      }
    }
  } finally {
    await client.end();
  }
}

const dbReady = await canConnect();

test(
  "scratch DB: real 0002 SQL creates auth tables and leaves legacy sessions intact",
  { skip: dbReady ? false : "postgres unavailable at IT_ADMIN_DATABASE_URL/default" },
  async () => {
    await recreateScratchDb();
    try {
      await applyMigrations();
      const client = new Client({ connectionString: scratchDbUrl() });
      await client.connect();
      try {
        const tables = await client.query<{ table_name: string }>(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
        );
        const names = tables.rows.map((r) => r.table_name);
        for (const table of AUTH_TABLES) assert.ok(names.includes(table), `missing table ${table}`);
        assert.ok(names.includes("sessions"), "legacy sessions table must remain");
        assert.ok(names.includes("lesson_progress"), "legacy domain tables must remain");

        const columns = await client.query<{ table_name: string; data_type: string }>(
          `SELECT table_name, data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND column_name IN ('expires_at', 'created_at', 'updated_at')
             AND table_name IN ('user', 'session', 'account', 'verification')`,
        );
        assert.ok(columns.rows.length > 0);
        for (const row of columns.rows) {
          assert.equal(row.data_type, "timestamp with time zone", `${row.table_name}.${row.data_type}`);
        }

        const legacy = await client.query<{ data_type: string }>(
          `SELECT data_type FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'sessions' AND column_name = 'expires_at'`,
        );
        assert.equal(legacy.rows[0]?.data_type, "timestamp without time zone", "legacy sessions convention unchanged");
      } finally {
        await client.end();
      }
    } finally {
      await dropScratchDb().catch(() => {});
    }
  },
);
