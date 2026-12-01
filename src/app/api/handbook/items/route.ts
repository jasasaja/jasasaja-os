import { requireOwner } from "../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../lib/http/same-origin.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
  parseQueryWith,
} from "../../../../lib/http/validation.ts";
import { createItem } from "../../../../lib/handbook/mutations.ts";
import { listItems } from "../../../../lib/handbook/queries.ts";
import { createItemBodySchema, listItemsQuerySchema } from "../../../../lib/handbook/schemas.ts";
import { getDb } from "../../../../../server/src/modules/shared/core/db.ts";

export async function GET(request: Request): Promise<Response> {
  try {
    await requireOwner(request);
    const query = parseQueryWith(listItemsQuerySchema, new URL(request.url).search);
    const { db } = getDb();
    return jsonDataResponse((await listItems(db, query)).data);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    await requireOwner(request);
    assertSameOriginJson(request);
    const raw = await readJsonBody(request);
    const body = createItemBodySchema.parse(raw);
    const { db } = getDb();
    const result = await createItem(db, body);
    return jsonMutationResponse(result.data, 201);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
