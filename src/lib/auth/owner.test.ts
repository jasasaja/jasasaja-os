import assert from "node:assert/strict";
import { test } from "node:test";
import { isAllowedOwnerEmail, parseOwnerEmails, assertOwnerUser } from "./owner.ts";

const OWNERS = parseOwnerEmails(" Owner@Example.COM , , second@example.com ");

test("owner allowlist: comma split, trim, case-insensitive, empty entries dropped", () => {
  assert.deepEqual(OWNERS, ["owner@example.com", "second@example.com"]);
  assert.deepEqual(parseOwnerEmails(undefined), []);
  assert.deepEqual(parseOwnerEmails("  , ,"), []);
});

test("owner allowlist accepts case/space variants and rejects unknown or empty list", () => {
  assert.equal(isAllowedOwnerEmail("OWNER@example.com", OWNERS), true);
  assert.equal(isAllowedOwnerEmail("  owner@EXAMPLE.com  ", OWNERS), true);
  assert.equal(isAllowedOwnerEmail("intruder@example.com", OWNERS), false);
  assert.equal(isAllowedOwnerEmail("owner@example.com", []), false);
});

test("database hook rejects unverified email and non-owner without leaking the allowlist", () => {
  assert.throws(
    () => assertOwnerUser({ email: "OWNER@example.com", emailVerified: false }, OWNERS),
    (error: unknown) => {
      const e = error as { status?: string; message?: string };
      assert.equal(e.status, "FORBIDDEN");
      assert.match(e.message ?? "", /Email belum terverifikasi/);
      assert.ok(!(e.message ?? "").includes("owner@example.com"));
      return true;
    },
  );

  assert.throws(
    () => assertOwnerUser({ email: "intruder@example.com", emailVerified: true }, OWNERS),
    (error: unknown) => {
      const e = error as { status?: string; message?: string };
      assert.equal(e.status, "FORBIDDEN");
      assert.ok(!(e.message ?? "").includes("owner@example.com"));
      assert.ok(!(e.message ?? "").includes("second@example.com"));
      return true;
    },
  );
});

test("database hook allows a verified owner", () => {
  assert.doesNotThrow(() => assertOwnerUser({ email: " owner@EXAMPLE.com ", emailVerified: true }, OWNERS));
});
