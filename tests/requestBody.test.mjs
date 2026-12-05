import assert from "node:assert/strict";
import { mock, test } from "node:test";

import { handler as createCheckIn } from "../.test-build/src/functions/createCheckIn.js";
import { handler as createShot } from "../.test-build/src/functions/createShot.js";
import { handler as createWeight } from "../.test-build/src/functions/createWeight.js";
import { handler as updateGoalWeight } from "../.test-build/src/functions/updateGoalWeight.js";
import { handler as updateProfile } from "../.test-build/src/functions/updateProfile.js";
import { dynamoDb } from "../.test-build/src/shared/dynamoDb.js";
import {
  hasArrayOverLimit,
  MAX_REQUEST_BODY_BYTES,
  parseJsonRequestBody,
} from "../.test-build/src/shared/requestBody.js";
import { MAX_SIDE_EFFECTS } from "../.test-build/src/shared/schema.js";

const validBodies = [
  {
    name: "createShot",
    handler: createShot,
    body: {
      dateTime: "2025-01-01T00:00:00.000Z",
      dosage: 2.5,
      notes: "a".repeat(250),
      sideEffects: Array(MAX_SIDE_EFFECTS).fill("nausea"),
    },
    statusCode: 201,
  },
  {
    name: "createCheckIn",
    handler: createCheckIn,
    body: {
      dateTime: "2025-01-01T00:00:00.000Z",
      notes: "a".repeat(250),
      sideEffects: Array(MAX_SIDE_EFFECTS).fill("nausea"),
    },
    statusCode: 201,
  },
  {
    name: "createWeight",
    handler: createWeight,
    body: { dateTime: "2025-01-01T00:00:00.000Z", weight: 75 },
    statusCode: 201,
  },
  {
    name: "updateProfile",
    handler: updateProfile,
    body: { displayName: "Tracksy", goalWeight: 70, startWeight: 75, height: 170 },
    statusCode: 200,
  },
  {
    name: "updateGoalWeight",
    handler: updateGoalWeight,
    body: { goalWeight: 70 },
    statusCode: 200,
  },
];

const eventFor = (body, isBase64Encoded = false) => ({
  body,
  isBase64Encoded,
  requestContext: {
    authorizer: {
      jwt: {
        claims: { sub: "test-user" },
      },
    },
  },
});

const profileAttributes = {
  userId: "test-user",
  recordKey: "profile",
  type: "profile",
  displayName: "Tracksy",
  goalWeight: 70,
  startWeight: 75,
  height: 170,
  unitSystem: "metric",
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
};

const mockDatabase = (context) =>
  context.mock.method(dynamoDb, "send", async () => ({ Attributes: profileAttributes }));

test("parses exactly 16 KiB of UTF-8 JSON and rejects the next byte", () => {
  const atLimit = JSON.stringify("é".repeat((MAX_REQUEST_BODY_BYTES - 2) / 2));
  assert.equal(Buffer.byteLength(atLimit, "utf8"), MAX_REQUEST_BODY_BYTES);
  assert.equal(parseJsonRequestBody(atLimit).kind, "parsed");

  const overLimit = JSON.stringify("é".repeat((MAX_REQUEST_BODY_BYTES - 2) / 2 + 1));
  assert.equal(parseJsonRequestBody(overLimit).kind, "too_large");
});

test("decodes base64 bodies before measuring and rejects malformed encodings", () => {
  const json = JSON.stringify({ dateTime: "2025-01-01T00:00:00.000Z", weight: 75 });
  assert.deepEqual(parseJsonRequestBody(Buffer.from(json).toString("base64"), true), {
    kind: "parsed",
    value: JSON.parse(json),
  });

  const oversized = "x".repeat(MAX_REQUEST_BODY_BYTES + 1);
  assert.equal(
    parseJsonRequestBody(Buffer.from(oversized).toString("base64"), true).kind,
    "too_large",
  );
  assert.equal(parseJsonRequestBody("not-base64!", true).kind, "invalid");
  assert.equal(parseJsonRequestBody(Buffer.from([0xff]).toString("base64"), true).kind, "invalid");
});

test("checks array size before schema validation while preserving the 20-item limit", () => {
  assert.equal(MAX_SIDE_EFFECTS, 20);
  assert.equal(hasArrayOverLimit({ sideEffects: Array(20) }, "sideEffects", MAX_SIDE_EFFECTS), false);
  assert.equal(hasArrayOverLimit({ sideEffects: Array(21) }, "sideEffects", MAX_SIDE_EFFECTS), true);
  assert.equal(hasArrayOverLimit({ sideEffects: "nausea" }, "sideEffects", MAX_SIDE_EFFECTS), false);
});

for (const { name, handler, body, statusCode } of validBodies) {
  test(`${name} accepts a valid request`, async (context) => {
    mockDatabase(context);
    const serializedBody = JSON.stringify(body);
    assert.ok(Buffer.byteLength(serializedBody, "utf8") <= MAX_REQUEST_BODY_BYTES);
    const response = await handler(eventFor(serializedBody));
    assert.equal(response.statusCode, statusCode);
    assert.equal(dynamoDb.send.mock.callCount(), 1);
  });
}

for (const { name, handler } of validBodies) {
  test(`${name} rejects an oversized request before database access`, async (context) => {
    mockDatabase(context);
    const body = JSON.stringify({ dateTime: "2025-01-01T00:00:00.000Z", value: "x" });
    const oversizedBody = `${body}${" ".repeat(MAX_REQUEST_BODY_BYTES - Buffer.byteLength(body) + 1)}`;

    const response = await handler(eventFor(oversizedBody));
    assert.equal(response.statusCode, 413);
    assert.deepEqual(JSON.parse(response.body), { message: "Request body too large" });
    assert.equal(dynamoDb.send.mock.callCount(), 0);
  });
}

test("rejects malformed JSON and invalid types without database access", async (context) => {
  mockDatabase(context);

  const malformedResponse = await createWeight(eventFor("{"));
  const invalidTypeResponse = await createShot(
    eventFor(
      JSON.stringify({
        dateTime: "2025-01-01T00:00:00.000Z",
        dosage: 2.5,
        sideEffects: "nausea",
      }),
    ),
  );
  const invalidExistingConstraint = await createWeight(
    eventFor(JSON.stringify({ dateTime: "2025-01-01T00:00:00.000Z", weight: -1 })),
  );

  assert.equal(malformedResponse.statusCode, 400);
  assert.deepEqual(JSON.parse(malformedResponse.body), { message: "Invalid weight data" });
  assert.equal(invalidTypeResponse.statusCode, 400);
  assert.deepEqual(JSON.parse(invalidTypeResponse.body), { message: "Invalid shot data" });
  assert.equal(invalidExistingConstraint.statusCode, 400);
  assert.equal(dynamoDb.send.mock.callCount(), 0);
});

for (const { name, handler, body } of validBodies.filter(({ name }) =>
  ["createShot", "createCheckIn"].includes(name),
)) {
  test(`${name} rejects more than 20 side effects before database access`, async (context) => {
    mockDatabase(context);
    const response = await handler(
      eventFor(
        JSON.stringify({
          ...body,
          sideEffects: [...Array(MAX_SIDE_EFFECTS).fill("nausea"), "invalid"],
        }),
      ),
    );

    assert.equal(response.statusCode, 400);
    assert.equal(dynamoDb.send.mock.callCount(), 0);
  });
}

test("accepts a valid base64-encoded body and writes once", async (context) => {
  mockDatabase(context);
  const body = JSON.stringify({ dateTime: "2025-01-01T00:00:00.000Z", weight: 75 });
  const response = await createWeight(eventFor(Buffer.from(body).toString("base64"), true));

  assert.equal(response.statusCode, 201);
  assert.equal(dynamoDb.send.mock.callCount(), 1);
});

test("rejects an oversized base64-encoded body before database access", async (context) => {
  mockDatabase(context);
  const body = Buffer.from("x".repeat(MAX_REQUEST_BODY_BYTES + 1)).toString("base64");
  const response = await createWeight(eventFor(body, true));

  assert.equal(response.statusCode, 413);
  assert.equal(dynamoDb.send.mock.callCount(), 0);
});

test("accepts the exact 16 KiB body boundary in a handler", async (context) => {
  mockDatabase(context);
  const body = JSON.stringify({ dateTime: "2025-01-01T00:00:00.000Z", weight: 75 });
  const exactBoundary = `${body}${" ".repeat(MAX_REQUEST_BODY_BYTES - Buffer.byteLength(body))}`;
  const response = await createWeight(eventFor(exactBoundary));

  assert.equal(Buffer.byteLength(exactBoundary), MAX_REQUEST_BODY_BYTES);
  assert.equal(response.statusCode, 201);
  assert.equal(dynamoDb.send.mock.callCount(), 1);
});
