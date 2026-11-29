import { requireOwner } from "../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../lib/http/route-error.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
  parseQueryWith,
} from "../../../lib/http/validation.ts";
import { listProjects } from "../../../lib/projects/queries.ts";
import { listProjectsQuerySchema } from "../../../lib/projects/schemas.ts";
import { getDb } from "../../../../server/src/modules/shared/core/db.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireOwner(request);
    const query = parseQueryWith(listProjectsQuerySchema, new URL(request.url).search);
    const { db } = getDb();
    return jsonDataResponse((await listProjects(db, query)).data);
  } catch (error) {
    // Helper ini menerjemahkan ZodError/AppError apa adanya, bukan khusus Handbook.
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
