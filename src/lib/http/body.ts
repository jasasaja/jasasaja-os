// SERVER-ONLY. Pembaca body JSON dengan batas yang sama dengan bodyLimit default
// Fastify (1 MiB). Error yang dilempar memakai envelope 500 generik yang sama
// dengan error handler Fastify untuk body kosong/rusak/terlampau besar.
import { jsonApiError } from "./api-error.ts";
import { RouteError } from "./route-error.ts";

export const MAX_JSON_BODY_BYTES = 1048576;

function invalidBodyError(): RouteError {
  return new RouteError(
    jsonApiError(500, "INTERNAL_ERROR", "Terjadi kesalahan. Silakan coba lagi."),
  );
}

export async function readJsonBody(request: Request): Promise<unknown> {
  if (!request.body) throw invalidBodyError();

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_JSON_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw invalidBodyError();
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RouteError) throw error;
    await reader.cancel().catch(() => undefined);
    throw invalidBodyError();
  }

  if (total === 0) throw invalidBodyError();

  let text: string;
  try {
    text = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
  } catch {
    throw invalidBodyError();
  }

  try {
    return JSON.parse(text);
  } catch {
    throw invalidBodyError();
  }
}

// Sukses mutasi memakai content-type yang sama dengan respons Fastify.
export function jsonMutationResponse(data: unknown, status: number): Response {
  return new Response(JSON.stringify({ data }), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
