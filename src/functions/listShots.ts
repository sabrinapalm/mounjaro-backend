import { QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2WithJWTAuthorizer } from "aws-lambda";

import { getDateTimeTimestamp } from "../shared/dateTime.js";
import { dynamoDb } from "../shared/dynamoDb.js";
import { jsonResponse } from "../shared/response.js";
import type { InjectionSite, SideEffect } from "../shared/schema.js";

type ShotRecord = {
  userId: string;
  recordKey: string;
  type: "shot";
  id: string;
  dateTime: string;
  dosage: number;
  injectionSite?: InjectionSite;
  sideEffects?: SideEffect[];
  notes?: string;
  createdAt: string;
  updatedAt: string;
};

export const handler = async (event: APIGatewayProxyEventV2WithJWTAuthorizer) => {
  const userId = event.requestContext.authorizer.jwt.claims.sub;

  const result = await dynamoDb.send(
    new QueryCommand({
      TableName: process.env.HEALTH_TABLE_NAME,
      KeyConditionExpression: "userId = :userId AND begins_with(recordKey, :recordPrefix)",
      ExpressionAttributeValues: {
        ":userId": userId,
        ":recordPrefix": "shot#",
      },
    }),
  );

  const records = (result.Items ?? []) as ShotRecord[];

  const shots = records
    .map(({ userId, recordKey, type, createdAt, updatedAt, ...shot }) => shot)
    .sort(
      (firstShot, secondShot) =>
        getDateTimeTimestamp(secondShot.dateTime) - getDateTimeTimestamp(firstShot.dateTime),
    );

  return jsonResponse(200, {
    shots,
  });
};
