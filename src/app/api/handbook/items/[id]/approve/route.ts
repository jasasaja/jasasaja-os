import { requireOwner } from "../../../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../../../lib/http/same-origin.ts";
import {
  handbookReadErrorResponse,
} from "../../../../../../lib/http/validation.ts";
import { approveVersion } from "../../../../../../lib/handbook/mutations.ts";
import {
  approveVersionBodySchema,
  idParamSchema,
} from "../../../../../../lib/handbook/schemas.ts";
import { getDb } from "../../../../../../../server/src/modules/shared/core/db.ts";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const { id } = await params;
    const raw = await readJsonBody(request);
    const parsed = idParamSchema.parse({ id });
    const body = approveVersionBodySchema.parse(raw);
    const { db } = getDb();
    const result = await approveVersion(db, parsed.id, body);
    return jsonMutationResponse(result.data, 200);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
