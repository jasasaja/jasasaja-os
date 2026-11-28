import { requireOwner } from "../../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../../lib/http/route-error.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
  parseQueryWith,
} from "../../../../lib/http/validation.ts";
import { listItems } from "../../../../lib/handbook/queries.ts";
import { listItemsQuerySchema } from "../../../../lib/handbook/schemas.ts";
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
