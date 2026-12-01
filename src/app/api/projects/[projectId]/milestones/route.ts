import { requireOwner } from "../../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../../lib/http/same-origin.ts";
import { handbookReadErrorResponse, jsonDataResponse } from "../../../../../lib/http/validation.ts";
import { createMilestone } from "../../../../../lib/projects/mutations.ts";
import { listMilestones } from "../../../../../lib/projects/queries.ts";
import { createMilestoneBodySchema, projectIdParamSchema } from "../../../../../lib/projects/schemas.ts";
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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const { projectId } = await params;
    const raw = await readJsonBody(request);
    const parsed = projectIdParamSchema.parse({ projectId });
    const body = createMilestoneBodySchema.parse(raw);
    const { db } = getDb();
    const result = await createMilestone(db, parsed.projectId, body);
    return jsonMutationResponse(result.data, 201);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
