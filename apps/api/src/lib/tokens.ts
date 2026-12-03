import { createHash, randomBytes } from "node:crypto";

/** 추측할 수 없는 128bit 토큰 (base64url 22자). 세션·초대·공유 링크에 씁니다. */
export function randomToken(): string {
  return randomBytes(16).toString("base64url");
}

/** DB 에는 토큰 원문 대신 이 해시만 저장합니다. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (s: string) => UUID_RE.test(s);
