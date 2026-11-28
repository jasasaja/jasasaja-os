import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const API_DIR = path.resolve(process.cwd(), "src/app/api");
const ROOT = process.cwd();

// Rute yang sengaja publik / tidak memakai requireOwner.
const ALLOWLIST = new Set([
  "health",
  "auth/[...all]",
  "auth/google/start",
  "[...path]",
]);

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

test("API routes default-deny: every non-allowlisted route.ts calls requireOwner", () => {
  const routeFiles = walk(API_DIR)
    .filter((file) => path.basename(file) === "route.ts")
    .sort();
  assert.ok(routeFiles.length > 0, "no API routes found");

  const seen = new Set<string>();
  for (const file of routeFiles) {
    const rel = path.relative(API_DIR, path.dirname(file)).split(path.sep).join("/");
    seen.add(rel);
    if (ALLOWLIST.has(rel)) continue;
    const source = fs.readFileSync(file, "utf8");
    assert.match(source, /\brequireOwner\s*\(/, `${rel} must call requireOwner`);
  }

  for (const allowed of ALLOWLIST) assert.ok(seen.has(allowed), `allowlisted route missing: ${allowed}`);
});

test("no proxy.ts or middleware.ts (auth checks are per-route)", () => {
  for (const candidate of ["proxy.ts", "middleware.ts", "src/proxy.ts", "src/middleware.ts"]) {
    assert.equal(fs.existsSync(path.join(ROOT, candidate)), false, `${candidate} must not exist`);
  }
});
