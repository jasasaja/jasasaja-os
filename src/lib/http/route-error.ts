// SERVER-ONLY. Membawa Response error envelope keluar dari helper server.
export class RouteError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(`Route error: ${response.status}`);
    this.name = "RouteError";
    this.response = response;
  }
}

export function routeErrorResponse(error: unknown): Response {
  if (error instanceof RouteError) return error.response;
  return Response.json(
    { error: { code: "INTERNAL_ERROR", message: "Terjadi kesalahan. Silakan coba lagi." } },
    { status: 500 },
  );
}
