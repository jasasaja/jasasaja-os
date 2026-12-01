import assert from "node:assert/strict";
import { test } from "node:test";
import { DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT } from "../../app/api/[...path]/route.ts";

const handlers = { GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS };

test("unmigrated /api/* catch-all returns Fastify-shaped JSON 404 for every method", async () => {
  for (const [method, handler] of Object.entries(handlers)) {
    const response = await handler(new Request("http://localhost:3100/api/does-not-exist", { method }));
    assert.equal(response.status, 404, `${method} status`);
    assert.match(response.headers.get("content-type") ?? "", /^application\/json/, `${method} content-type`);
    assert.deepEqual(await response.json(), {
      error: { code: "NOT_FOUND", message: "Data tidak ditemukan." },
    });
  }
});
