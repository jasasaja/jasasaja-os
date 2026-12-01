import { requireOwner } from "../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../lib/http/same-origin.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
  parseQueryWith,
} from "../../../lib/http/validation.ts";
import { createProject } from "../../../lib/projects/mutations.ts";
import { listProjects } from "../../../lib/projects/queries.ts";
import { createProjectBodySchema, listProjectsQuerySchema } from "../../../lib/projects/schemas.ts";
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

export async function POST(request: Request): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const raw = await readJsonBody(request);
    const body = createProjectBodySchema.parse(raw);
    const { db } = getDb();
    const result = await createProject(db, body);
    return jsonMutationResponse(result.data, 201);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
