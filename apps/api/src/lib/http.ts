import type { ErrorCode } from "@ourkit/schema";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodType, ZodTypeDef } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: ContentfulStatusCode,
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const errors = {
  unauthorized: () => new HttpError(401, "unauthorized", "로그인이 필요합니다."),
  /** 권한이 없는 리소스도 존재를 숨기려고 404 로 응답합니다. */
  notFound: () => new HttpError(404, "not_found", "찾을 수 없습니다."),
  forbidden: (message = "권한이 없습니다.") => new HttpError(403, "forbidden", message),
  badRequest: (message = "요청 형식이 올바르지 않습니다.") =>
    new HttpError(400, "bad_request", message),
};

export async function parseJson<T>(
  c: Context,
  schema: ZodType<T, ZodTypeDef, unknown>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await c.req.json();
  } catch {
    throw errors.badRequest("JSON 본문이 필요합니다.");
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw errors.badRequest(
      parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", "),
    );
  }
  return parsed.data;
}

export const iso = (d: Date) => d.toISOString();
