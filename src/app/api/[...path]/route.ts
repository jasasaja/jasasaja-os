import { jsonApiError } from "../../../lib/http/api-error.ts";

// Fallback untuk /api/* yang belum dimigrasi: selalu JSON 404, bukan HTML 200.
// Rute spesifik (health, auth/[...all], auth/google/start) menang lebih dulu.
function notFound(_request: Request): Response {
  return jsonApiError(404, "NOT_FOUND", "Data tidak ditemukan.");
}

export const GET = notFound;
export const POST = notFound;
export const PUT = notFound;
export const PATCH = notFound;
export const DELETE = notFound;
export const HEAD = notFound;
export const OPTIONS = notFound;
