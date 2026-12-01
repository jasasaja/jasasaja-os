import assert from "node:assert/strict";
import { test } from "node:test";
import { GET } from "../../app/api/auth/google/start/route.ts";
import { auth } from "../auth/index.ts";
import { safeError } from "./safe-error.ts";

const SECRET = "password=fake-secret-123";
const EMPTY = { name: undefined, code: undefined, causeName: undefined, causeCode: undefined };

test("safe-error: message text is never copied into the safe fields", () => {
  const error = Object.assign(new Error(SECRET), { code: "FAKE_CODE" });
  const result = safeError(error);

  assert.equal(JSON.stringify(result).includes(SECRET), false);
  assert.deepEqual(result, { ...EMPTY, name: "Error", code: "FAKE_CODE" });
});

test("safe-error: pg-like code and Drizzle-like cause code are preserved", () => {
  assert.deepEqual(safeError({ name: "DatabaseError", code: "28P01" }), {
    ...EMPTY,
    name: "DatabaseError",
    code: "28P01",
  });
  assert.deepEqual(safeError({ name: "DrizzleQueryError", cause: { code: "28P01" } }), {
    ...EMPTY,
    name: "DrizzleQueryError",
    causeCode: "28P01",
  });
});

test("safe-error: non-Error values do not throw", () => {
  for (const value of ["boom", null, undefined, 42, { cause: "boom" }]) {
    assert.deepEqual(safeError(value), EMPTY);
  }
});

test("google/start keeps the generic 401 and logs only safe fields when auth fails", async () => {
  const originalApi = Object.getOwnPropertyDescriptor(auth, "api");
  assert.ok(originalApi, "auth.api descriptor must exist");
  const originalConsoleError = console.error;
  const logs: string[] = [];
  console.error = (...args: Parameters<typeof console.error>) => {
    logs.push(args.map((arg) => String(arg)).join(" "));
  };

  try {
    Object.defineProperty(auth, "api", {
      configurable: true,
      value: {
        signInSocial: async () => {
          throw Object.assign(new Error(SECRET), { code: "28P01" });
        },
      } as unknown as typeof auth.api,
    });

    const response = await GET(new Request("http://localhost:3100/api/auth/google/start"));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: { code: "UNAUTHENTICATED", message: "Autentikasi Google gagal. Silakan coba lagi." },
    });

    assert.equal(logs.length, 1);
    assert.equal(logs[0]?.includes(SECRET), false);
    const entry = JSON.parse(logs[0] ?? "{}") as Record<string, unknown>;
    assert.equal(entry.level, "error");
    assert.equal(entry.scope, "auth.google.start");
    assert.equal(entry.code, "28P01");
    assert.equal("message" in entry, false);
  } finally {
    Object.defineProperty(auth, "api", originalApi);
    console.error = originalConsoleError;
  }
});
