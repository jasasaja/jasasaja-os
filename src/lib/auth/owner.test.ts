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

test("owner denial logs reason only, never email or name", () => {
  const originalWarn = console.warn;
  const logs: string[] = [];
  console.warn = (...args: Parameters<typeof console.warn>) => {
    logs.push(args.map((arg) => String(arg)).join(" "));
  };

  try {
    const nonOwner = { email: "intruder@example.com", name: "Nama Rahasia", emailVerified: true };
    const unverified = { email: "owner@example.com", name: "Nama Rahasia", emailVerified: false };

    assert.throws(() => assertOwnerUser(nonOwner, OWNERS));
    assert.throws(() => assertOwnerUser(unverified, OWNERS));

    assert.equal(logs.length, 2);
    assert.deepEqual(logs.map((line) => JSON.parse(line)), [
      { level: "warn", scope: "auth.owner_denied", reason: "not_owner" },
      { level: "warn", scope: "auth.owner_denied", reason: "email_unverified" },
    ]);
    assert.equal(logs.join(" ").includes("intruder@example.com"), false);
    assert.equal(logs.join(" ").includes("owner@example.com"), false);
    assert.equal(logs.join(" ").includes("Nama Rahasia"), false);
  } finally {
    console.warn = originalWarn;
  }
});
