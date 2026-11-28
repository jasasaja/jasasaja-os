import assert from "node:assert/strict";
import { test } from "node:test";
import { readAuthEnv, type AuthEnv } from "./env.ts";

const SECRET = "x".repeat(32);

function validEnv(): Record<string, string> {
  return {
    BETTER_AUTH_URL: "http://localhost:3100/",
    BETTER_AUTH_SECRET: SECRET,
    GOOGLE_CLIENT_ID: "fake-client-id",
    GOOGLE_CLIENT_SECRET: "fake-client-secret",
    DATABASE_URL: "postgresql://fake:fake@localhost:5432/fake",
    OWNER_EMAILS: " Owner@Example.com , other@example.com ",
  };
}

test("auth env: required variables are parsed and owner list follows legacy semantics", () => {
  const env = readAuthEnv(validEnv() as unknown as NodeJS.ProcessEnv) as AuthEnv;
  assert.equal(env.baseUrl, "http://localhost:3100");
  assert.deepEqual(env.ownerEmails, ["owner@example.com", "other@example.com"]);
  assert.equal(env.googleClientId, "fake-client-id");
});

test("auth env: fail-fast when a required variable is missing; message names but never prints values", () => {
  for (const name of ["BETTER_AUTH_URL", "BETTER_AUTH_SECRET", "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "DATABASE_URL"]) {
    const source = validEnv();
    delete source[name];
    assert.throws(
      () => readAuthEnv(source as unknown as NodeJS.ProcessEnv),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, new RegExp(name));
        assert.ok(!message.includes("fake-client"));
        assert.ok(!message.includes("postgresql://"));
        return true;
      },
    );
  }
});

test("auth env: empty or short secret fails fast without echoing the value", () => {
  for (const secret of ["", "  ", "y".repeat(31)]) {
    assert.throws(
      () => readAuthEnv({ ...validEnv(), BETTER_AUTH_SECRET: secret } as unknown as NodeJS.ProcessEnv),
      (error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        assert.match(message, /BETTER_AUTH_SECRET/);
        if (secret.trim()) assert.ok(!message.includes(secret.trim()));
        return true;
      },
    );
  }
});
