// SERVER-ONLY. Padanan Next untuk dua bagian dari error/query handling Fastify
// (server/src/app.ts:10-16 dan fast-querystring yang dipakai Fastify 5).
import { ZodError, type ZodType } from "zod";
import { AppError } from "../../../server/src/modules/shared/core/errors.ts";

export type FastifyQuery = Record<string, string | string[]>;

export function formatZodDetails(error: ZodError) {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join(".") : "body",
    rule: issue.code.toLowerCase(),
    message: issue.message,
  }));
}

// Fastify menerima substring setelah "?" dan mem-parsingnya dengan fast-querystring:
// kunci berulang → array, "+" → spasi, `q[]` tetap literal, tanpa nested object/coercion.
export function parseFastifyQuery(search: string): FastifyQuery {
  const result: FastifyQuery = Object.create(null) as FastifyQuery;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const [key, value] of params) {
    const previous = result[key];
    if (previous === undefined) {
      result[key] = value;
    } else if (Array.isArray(previous)) {
      previous.push(value);
    } else {
      result[key] = [previous, value];
    }
  }
  return result;
}

export function parseQueryWith<T>(schema: ZodType<T>, search: string): T {
  return schema.parse(parseFastifyQuery(search));
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

export function jsonDataResponse(data: unknown): Response {
  return jsonResponse({ data }, 200);
}

export function zodValidationResponse(error: ZodError): Response {
  return jsonResponse(
    {
      error: {
        code: "VALIDATION_ERROR",
        message: "Periksa kembali data yang Anda kirim.",
        details: formatZodDetails(error),
      },
    },
    400,
  );
}

// Zod dan AppError harus diterjemahkan sama seperti registerApiErrorHandlers Fastify.
// Mengembalikan null untuk error lain agar routeErrorResponse (500) yang menangani.
export function handbookReadErrorResponse(error: unknown): Response | null {
  if (error instanceof ZodError) return zodValidationResponse(error);
  if (error instanceof AppError) {
    return jsonResponse(
      {
        error: {
          code: error.code,
          message: error.message,
          ...(error.details ? { details: error.details } : {}),
        },
      },
      error.statusCode,
    );
  }
  return null;
}
