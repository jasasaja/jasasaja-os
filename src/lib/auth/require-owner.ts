// SERVER-ONLY. Pemeriksaan sesi per route (tanpa proxy.ts / middleware.ts).
import { jsonApiError } from "../http/api-error.ts";
import { RouteError } from "../http/route-error.ts";
import { readAuthEnv } from "./env.ts";
import { getAuth } from "./index.ts";
import { isAllowedOwnerEmail } from "./owner.ts";

type SessionResult = Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["getSession"]>>;
type OwnerSession = NonNullable<SessionResult>;
export type OwnerDecision =
  | { kind: "ok"; value: OwnerSession }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" };

export function evaluateOwnerSession(
  result: SessionResult,
  ownerEmails: string[],
): OwnerDecision {
  if (!result) return { kind: "unauthenticated" };
  if (!isAllowedOwnerEmail(result.user.email, ownerEmails)) return { kind: "forbidden" };
  return { kind: "ok", value: result };
}

export function ownerSessionError(decision: Exclude<OwnerDecision, { kind: "ok" }>): RouteError {
  if (decision.kind === "unauthenticated") {
    return new RouteError(
      jsonApiError(401, "UNAUTHENTICATED", "Sesi tidak valid. Silakan masuk kembali."),
    );
  }
  return new RouteError(jsonApiError(403, "FORBIDDEN", "Akun ini tidak memiliki akses."));
}

export async function requireOwner(request: Request): Promise<OwnerSession> {
  const result = await getAuth().api.getSession({ headers: request.headers });
  const decision = evaluateOwnerSession(result, readAuthEnv().ownerEmails);
  if (decision.kind !== "ok") throw ownerSessionError(decision);
  return decision.value;
}
