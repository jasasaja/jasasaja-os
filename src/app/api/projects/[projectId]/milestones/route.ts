import { requireOwner } from "../../../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../../../lib/http/route-error.ts";
import { handbookReadErrorResponse, jsonDataResponse } from "../../../../../lib/http/validation.ts";
import { listMilestones } from "../../../../../lib/projects/queries.ts";
import { projectIdParamSchema } from "../../../../../lib/projects/schemas.ts";
import { getDb } from "../../../../../../server/src/modules/shared/core/db.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    const { projectId } = await params;
    const parsed = projectIdParamSchema.parse({ projectId });
    const { db } = getDb();
    return jsonDataResponse((await listMilestones(db, parsed.projectId)).data);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
