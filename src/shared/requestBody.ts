export const MAX_REQUEST_BODY_BYTES = 16 * 1024;

const MAX_BASE64_BODY_BYTES = 4 * Math.ceil(MAX_REQUEST_BODY_BYTES / 3);
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/;

export type RequestBodyResult =
  | { kind: "parsed"; value: unknown }
  | { kind: "invalid" }
  | { kind: "too_large" };

export const parseJsonRequestBody = (
  body: string | undefined,
  isBase64Encoded = false,
): RequestBodyResult => {
  if (!body) {
    return { kind: "parsed", value: null };
  }

  let jsonBody = body;

  if (isBase64Encoded) {
    if (Buffer.byteLength(body, "utf8") > MAX_BASE64_BODY_BYTES) {
      return { kind: "too_large" };
    }

    if (!BASE64_PATTERN.test(body) || body.length % 4 === 1) {
      return { kind: "invalid" };
    }

    const decodedBody = Buffer.from(body, "base64");

    if (decodedBody.toString("base64").replace(/=+$/, "") !== body.replace(/=+$/, "")) {
      return { kind: "invalid" };
    }

    if (decodedBody.byteLength > MAX_REQUEST_BODY_BYTES) {
      return { kind: "too_large" };
    }

    try {
      jsonBody = new TextDecoder("utf-8", { fatal: true }).decode(decodedBody);
    } catch {
      return { kind: "invalid" };
    }
  } else if (Buffer.byteLength(body, "utf8") > MAX_REQUEST_BODY_BYTES) {
    return { kind: "too_large" };
  }

  try {
    return { kind: "parsed", value: JSON.parse(jsonBody) as unknown };
  } catch {
    return { kind: "invalid" };
  }
};

export const hasArrayOverLimit = (value: unknown, property: string, maxLength: number): boolean => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const propertyValue = (value as Record<string, unknown>)[property];
  return Array.isArray(propertyValue) && propertyValue.length > maxLength;
};
