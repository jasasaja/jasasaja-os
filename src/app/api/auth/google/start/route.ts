import { auth } from "../../../../../lib/auth/index.ts";
import { jsonApiError } from "../../../../../lib/http/api-error.ts";
import { safeError } from "../../../../../lib/log/safe-error.ts";

// Titik masuk login dari browser (tanpa UI/Client Component baru).
export async function GET(request: Request): Promise<Response> {
  try {
    const result = await auth.api.signInSocial({
      body: {
        provider: "google",
        callbackURL: "/",
        errorCallbackURL: "/",
        disableRedirect: true,
      },
      headers: request.headers,
    });

    if (!result.url) {
      return jsonApiError(503, "SERVICE_UNAVAILABLE", "Google Login belum dikonfigurasi.");
    }
    return Response.redirect(result.url, 302);
  } catch (error) {
    console.error(JSON.stringify({ level: "error", scope: "auth.google.start", ...safeError(error) }));
    return jsonApiError(401, "UNAUTHENTICATED", "Autentikasi Google gagal. Silakan coba lagi.");
  }
}
