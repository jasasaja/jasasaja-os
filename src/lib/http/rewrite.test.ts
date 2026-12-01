import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { DEV_API_REWRITE_SOURCE } from "../../../next.config.ts";

const require = createRequire(import.meta.url);
const { match } = require("next/dist/compiled/path-to-regexp") as {
  match: (source: string) => (path: string) => unknown;
};

const isProxied = match(DEV_API_REWRITE_SOURCE) as (path: string) => unknown;

test("dev rewrite excludes migrated prefixes but keeps lookalikes proxied", () => {
  const expectedProxied: Record<string, boolean> = {
    "/api/handbook": false,
    "/api/handbook/categories": false,
    "/api/handbook/items/00000000-0000-4000-8000-000000000005": false,
    "/api/handbook/items/00000000-0000-4000-8000-000000000005/versions": false,
    "/api/projects": false,
    "/api/projects/00000000-0000-4000-8000-000000000005": false,
    "/api/projects/00000000-0000-4000-8000-000000000005/milestones": false,
    "/api/projects/00000000-0000-4000-8000-000000000005/milestones/00000000-0000-4000-8000-000000000006": false,
    "/api/projects/00000000-0000-4000-8000-000000000005/tasks": false,
    "/api/healthx": true,
    "/api/handbookx": true,
    "/api/projectsx": true,
    "/api/learning": true,
    // Pengecualian lama tetap berlaku.
    "/api/health": false,
    "/api/auth/me": false,
  };

  for (const [path, expected] of Object.entries(expectedProxied)) {
    assert.equal(Boolean(isProxied(path)), expected, path);
  }
});
