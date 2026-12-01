import { requireOwner } from "../../../../../../lib/auth/require-owner.ts";
import { jsonMutationResponse, readJsonBody } from "../../../../../../lib/http/body.ts";
import { routeErrorResponse } from "../../../../../../lib/http/route-error.ts";
import { assertSameOriginJson } from "../../../../../../lib/http/same-origin.ts";
import {
  handbookReadErrorResponse,
  jsonDataResponse,
} from "../../../../../../lib/http/validation.ts";
import { createVersion } from "../../../../../../lib/handbook/mutations.ts";
import { listVersions } from "../../../../../../lib/handbook/queries.ts";
import {
  createVersionBodySchema,
  idParamSchema,
} from "../../../../../../lib/handbook/schemas.ts";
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
    const body = createVersionBodySchema.parse(raw);
    const { db } = getDb();
    const result = await createVersion(db, parsed.id, body);
    return jsonMutationResponse(result.data, 201);
  } catch (error) {
    return handbookReadErrorResponse(error) ?? routeErrorResponse(error);
  }
}
