import { OurkitApiError } from "@ourkit/client";

/** 사용자에게 보여 줄 오류 문구. 서버 메시지는 이미 한국어입니다. */
export function errorText(e: unknown): string {
  if (e instanceof OurkitApiError) {
    if (e.code === "conflict")
      return "그사이 다른 사람이 먼저 고쳤어요. 새로고침한 뒤 다시 해 주세요.";
    if (e.code === "rate_limited") return "잠시 뒤에 다시 해 주세요.";
    if (e.code === "store_gone") return "스토어에서 내려간 앱이에요.";
    if (e.status === 404) return "찾을 수 없어요. 링크가 꺼졌거나 지워졌을 수 있어요.";
    if (e.code === "network") return "인터넷 연결을 확인해 주세요.";
    return e.message;
  }
  return "문제가 생겼어요. 잠시 뒤에 다시 해 주세요.";
}

export const isNotFound = (e: unknown) => e instanceof OurkitApiError && e.status === 404;
/** 신고가 쌓여 운영자가 확인할 때까지 닫힌 링크 */
export const isLinkBlocked = (e: unknown) =>
  e instanceof OurkitApiError && e.code === "link_blocked";
