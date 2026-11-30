import { requireOwner } from "../../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../../lib/http/same-origin.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
} from "../../../../../lib/http/validation.ts";
import { updateItemMetadata } from "../../../../../lib/handbook/mutations.ts";
import { getItem } from "../../../../../lib/handbook/queries.ts";
import { idParamSchema, updateItemBodySchema } from "../../../../../lib/handbook/schemas.ts";
import { getDb } from "../../../../../../server/src/modules/shared/core/db.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    const { id } = await params;
    const parsed = idParamSchema.parse({ id });
    const { db } = getDb();
    return jsonDataResponse((await getItem(db, parsed.id)).data);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const { id } = await params;
    const raw = await readJsonBody(request);
    const parsed = idParamSchema.parse({ id });
    const body = updateItemBodySchema.parse(raw);
    const { db } = getDb();
    const result = await updateItemMetadata(db, parsed.id, body);
    return jsonMutationResponse(result.data, 200);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
