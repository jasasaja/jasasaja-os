import { requireOwner } from "../../../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../../../lib/http/route-error.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
  parseQueryWith,
} from "../../../../../lib/http/validation.ts";
import { listTasks } from "../../../../../lib/projects/queries.ts";
import { listTasksQuerySchema, projectIdParamSchema } from "../../../../../lib/projects/schemas.ts";
import { getDb } from "../../../../../../server/src/modules/shared/core/db.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    const { projectId } = await params;
    const parsed = projectIdParamSchema.parse({ projectId });
    const query = parseQueryWith(listTasksQuerySchema, new URL(request.url).search);
    const { db } = getDb();
    return jsonDataResponse((await listTasks(db, parsed.projectId, query)).data);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
