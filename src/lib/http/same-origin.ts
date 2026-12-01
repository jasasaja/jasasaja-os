// SERVER-ONLY. Pengganti pengecekan X-CSRF-Token lama untuk mutasi JSON.
import { readAuthEnv } from "../auth/env.ts";
import { jsonApiError } from "./api-error.ts";
import { RouteError } from "./route-error.ts";

function requestOrigin(request: Request): string | undefined {
  const raw = request.headers.get("origin") ?? request.headers.get("referer");
  if (!raw?.trim()) return undefined;
  try {
    return new URL(raw).origin;
  } catch {
    return undefined;
  }
}

export function assertSameOriginJson(request: Request): void {
  const expected = new URL(readAuthEnv().baseUrl).origin;
  if (requestOrigin(request) !== expected) {
    throw new RouteError(jsonApiError(403, "FORBIDDEN", "Origin request tidak diizinkan."));
  }
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    throw new RouteError(jsonApiError(415, "VALIDATION_ERROR", "Content-Type harus application/json."));
  }
}
