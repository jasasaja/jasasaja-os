import { requireOwner } from "../../../../../../lib/auth/require-owner.ts";
import { routeErrorResponse } from "../../../../../../lib/http/route-error.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
} from "../../../../../../lib/http/validation.ts";
import { listVersions } from "../../../../../../lib/handbook/queries.ts";
import { idParamSchema } from "../../../../../../lib/handbook/schemas.ts";
import { getDb } from "../../../../../../../server/src/modules/shared/core/db.ts";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    await requireOwner(request);
    const { id } = await params;
    const parsed = idParamSchema.parse({ id });
    const { db } = getDb();
    return jsonDataResponse((await listVersions(db, parsed.id)).data);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
