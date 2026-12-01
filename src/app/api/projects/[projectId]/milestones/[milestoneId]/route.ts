import { requireOwner } from "../../../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../../../lib/http/same-origin.ts";
import { handbookReadErrorResponse } from "../../../../../../lib/http/validation.ts";
import { updateMilestone } from "../../../../../../lib/projects/mutations.ts";
import {
  milestoneIdParamSchema,
  updateMilestoneBodySchema,
} from "../../../../../../lib/projects/schemas.ts";
import { getDb } from "../../../../../../../server/src/modules/shared/core/db.ts";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ projectId: string; milestoneId: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const { projectId, milestoneId } = await params;
    const raw = await readJsonBody(request);
    const parsed = milestoneIdParamSchema.parse({ projectId, milestoneId });
    const body = updateMilestoneBodySchema.parse(raw);
    const { db } = getDb();
    const result = await updateMilestone(db, parsed.projectId, parsed.milestoneId, body);
    return jsonMutationResponse(result.data, 200);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
