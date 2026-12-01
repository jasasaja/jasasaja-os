// SERVER-ONLY. Envelope error yang sama dengan Fastify (server/src/app.ts).
import type { ApiErrorCode } from "../../../server/src/modules/shared/core/errors.ts";

export function jsonApiError(
  status: number,
  code: ApiErrorCode,
  message: string,
  details?: Array<{ field: string; rule: string; message: string }>,
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    { status },
  );
}
