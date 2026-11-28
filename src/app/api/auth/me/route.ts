import { requireOwner } from "../../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../../lib/http/route-error.ts";

// UI lama memanggil endpoint ini; bentuk { data } mengikuti Fastify.
export async function GET(request: Request): Promise<Response> {
  try {
    const { user } = await requireOwner(request);
    return Response.json({
      data: {
        owner: {
          id: user.id,
          email: user.email,
          displayName: user.name || user.email,
        },
        // Better Auth tidak menyimpan CSRF token milik sesi lama (tabel `sessions`).
        csrfToken: null,
      },
    });
  } catch (error) {
    return routeErrorResponse(error);
  }
}
