import { PutCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";
import dayjs from "dayjs";
import { z } from "zod";
import { parseUtcDateTime } from "../shared/dateTime.js";
import { dynamoDb } from "../shared/dynamoDb.js";
import { hasArrayOverLimit, parseJsonRequestBody } from "../shared/requestBody.js";
import { errorResponse, jsonResponse } from "../shared/response.js";
import {
  injectionSiteSchema,
  MAX_SIDE_EFFECTS,
  optionalTrimmedString,
  sideEffectSchema,
} from "../shared/schema.js";

const createShotSchema = z.object({
  id: z.string().min(1).optional(),
  dateTime: z.string().datetime(),
  dosage: z.coerce.number().positive(),
  injectionSite: injectionSiteSchema.optional(),
  notes: optionalTrimmedString(250),
  sideEffects: z.array(sideEffectSchema).max(MAX_SIDE_EFFECTS).optional(),
});

export const handler = async (event: APIGatewayProxyEventV2WithJWTAuthorizer) => {
  const requestBody = parseJsonRequestBody(event.body, event.isBase64Encoded);

  if (requestBody.kind === "too_large") {
    return errorResponse(413, "Request body too large");
  }

  const parsedBody = requestBody.kind === "parsed" ? requestBody.value : null;

  if (hasArrayOverLimit(parsedBody, "sideEffects", MAX_SIDE_EFFECTS)) {
    return errorResponse(400, "Invalid shot data");
  }

  const validationResult = createShotSchema.safeParse(parsedBody);

  if (!validationResult.success) {
    return errorResponse(400, "Invalid shot data");
  }

  const body = validationResult.data;
  const shotDateTime = parseUtcDateTime(body.dateTime);

  if (!shotDateTime) {
    return errorResponse(400, "Invalid shot date time");
  }

  const now = dayjs().toISOString();
  const id = body.id ?? `shot_${crypto.randomUUID()}`;
  const dateTime = shotDateTime.toISOString();

  const shot = {
    userId: event.requestContext.authorizer.jwt.claims.sub,
    recordKey: `shot#${dateTime}#${id}`,
    type: "shot",
    id,
    dateTime,
    dosage: body.dosage,
    ...(body.injectionSite ? { injectionSite: body.injectionSite } : {}),
    ...(body.sideEffects?.length ? { sideEffects: body.sideEffects } : {}),
    ...(body.notes ? { notes: body.notes } : {}),
    createdAt: now,
    updatedAt: now,
  };

  await dynamoDb.send(
    new PutCommand({
      TableName: process.env.HEALTH_TABLE_NAME,
      Item: shot,
      ConditionExpression: "attribute_not_exists(userId) AND attribute_not_exists(recordKey)",
    }),
  );

  const { userId, recordKey, type, ...frontendShot } = shot;

  return jsonResponse(201, frontendShot);
};
