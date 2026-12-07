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
  conflict: (message: string) => new HttpError(409, "conflict", message),
  tooLarge: (message = "데이터가 너무 큽니다.") => new HttpError(413, "payload_too_large", message),
  quota: (message: string) => new HttpError(409, "quota_exceeded", message),
  unavailable: (message = "잠시 쓸 수 없어요. 조금 뒤에 다시 시도해 주세요.") =>
    new HttpError(503, "unavailable", message),
  rateLimited: () =>
    new HttpError(429, "rate_limited", "요청이 너무 많아요. 잠시 뒤에 다시 시도해 주세요."),
  participantRequired: () => new HttpError(401, "participant_required", "먼저 참여해 주세요."),
  nicknameRequired: () => new HttpError(403, "nickname_required", "닉네임을 먼저 정해 주세요."),
  linkBlocked: () =>
    new HttpError(
      403,
      "link_blocked",
      "신고가 접수되어 이 링크를 잠시 닫았어요. 확인한 뒤 다시 열 수 있어요.",
    ),
};

/** JSON 으로 바꿨을 때의 바이트 수 */
export const jsonBytes = (v: unknown) => Buffer.byteLength(JSON.stringify(v ?? null), "utf8");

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
