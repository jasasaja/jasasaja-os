import assert from "node:assert/strict";
import { test } from "node:test";
import { routeErrorResponse } from "../http/route-error.ts";
import { evaluateOwnerSession, ownerSessionError } from "./require-owner.ts";

const OWNERS = ["owner@example.com", "second@example.com"];

type SessionResult = Parameters<typeof evaluateOwnerSession>[0];

function session(email: string): SessionResult {
  return {
    session: {
      id: "session-1",
      userId: "user-1",
      token: "token-1",
      createdAt: new Date("2026-11-28T00:00:00Z"),
      updatedAt: new Date("2026-11-28T00:00:00Z"),
      expiresAt: new Date("2026-12-28T00:00:00Z"),
    },
    user: {
      id: "user-1",
      name: "Owner",
      email,
      emailVerified: true,
      createdAt: new Date("2026-11-28T00:00:00Z"),
      updatedAt: new Date("2026-11-28T00:00:00Z"),
    },
  } as unknown as SessionResult;
}

test("evaluateOwnerSession: no session is unauthenticated, non-owner is forbidden, owner is accepted", () => {
  assert.deepEqual(evaluateOwnerSession(null, OWNERS), { kind: "unauthenticated" });
  assert.deepEqual(evaluateOwnerSession(session("intruder@example.com"), OWNERS), { kind: "forbidden" });
  assert.deepEqual(evaluateOwnerSession(session("OWNER@example.com"), []), { kind: "forbidden" });

  const accepted = evaluateOwnerSession(session(" OWNER@Example.com "), OWNERS);
  assert.equal(accepted.kind, "ok");
  if (accepted.kind === "ok") assert.equal(accepted.value.user.id, "user-1");
});

test("requireOwner 401 envelope matches Fastify (UNAUTHENTICATED, no details)", async () => {
  const response = routeErrorResponse(ownerSessionError({ kind: "unauthenticated" }));
  assert.equal(response.status, 401);
  assert.match(response.headers.get("content-type") ?? "", /^application\/json/);
  assert.deepEqual(await response.json(), {
    error: { code: "UNAUTHENTICATED", message: "Sesi tidak valid. Silakan masuk kembali." },
  });
});

test("requireOwner 403 envelope does not leak the email or the allowlist", async () => {
  const response = routeErrorResponse(ownerSessionError({ kind: "forbidden" }));
  assert.equal(response.status, 403);
  const body = (await response.json()) as { error: { code: string; message: string } };
  assert.equal(body.error.code, "FORBIDDEN");
  assert.equal(body.error.message, "Akun ini tidak memiliki akses.");
  for (const email of OWNERS) assert.ok(!body.error.message.includes(email));
});
