// SERVER-ONLY. Pembaca body JSON dengan batas yang sama dengan bodyLimit default
// Fastify (1 MiB). JSON kosong/rusak -> 400, body terlampau besar -> 413;
// keduanya memakai kode VALIDATION_ERROR yang sudah ada (Keputusan C0).
import { jsonApiError } from "./api-error.ts";
import { RouteError } from "./route-error.ts";

export const MAX_JSON_BODY_BYTES = 1048576;

const VALIDATION_MESSAGE = "Periksa kembali data yang Anda kirim.";

function invalidBodyError(): RouteError {
  return new RouteError(jsonApiError(400, "VALIDATION_ERROR", VALIDATION_MESSAGE));
}

function oversizedBodyError(): RouteError {
  return new RouteError(jsonApiError(413, "VALIDATION_ERROR", VALIDATION_MESSAGE));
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
        throw oversizedBodyError();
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
