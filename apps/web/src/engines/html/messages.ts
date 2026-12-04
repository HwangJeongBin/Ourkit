/**
 * 실행 칸(iframe)이 부모 화면에 보내는 메시지 검사. 설계: docs/stage2-design.md 3장.
 * 우리 iframe 의 창에서 온, 출처 없는("null") 격리 칸의 메시지만 받습니다.
 * 다른 창·탭이나 같은 출처 페이지가 흉내 낸 메시지는 버립니다.
 */
export type RunErrorKind = "error" | "resource" | "rejection" | "blocked" | "console";

export interface RunError {
  kind: RunErrorKind;
  message: string;
  where: string;
}

export type RunMessage =
  | { type: "loaded" }
  | { type: "expired" }
  | { type: "failed" }
  | ({ type: "error" } & RunError)
  /** 연결 다리 호출(window.ourkit). 인자 검사는 bridge.ts 가 합니다. */
  | { type: "call"; id: number; method: string; args: unknown[] };

const KINDS: readonly string[] = ["error", "resource", "rejection", "blocked", "console"];

export function readRunMessage(
  e: Pick<MessageEvent, "data" | "origin" | "source">,
  frame: Window | null | undefined,
): RunMessage | null {
  if (!frame || e.source !== frame || e.origin !== "null") return null;
  const d = e.data as Record<string, unknown> | null;
  if (!d || typeof d !== "object" || d.__ourkit !== 1) return null;
  switch (d.type) {
    case "loaded":
    case "expired":
    case "failed":
      return { type: d.type };
    case "error":
      return {
        type: "error",
        kind:
          typeof d.kind === "string" && KINDS.includes(d.kind) ? (d.kind as RunErrorKind) : "error",
        message: typeof d.message === "string" ? d.message.slice(0, 1000) : "",
        where: typeof d.where === "string" ? d.where.slice(0, 50) : "",
      };
    case "call":
      if (
        typeof d.id !== "number" ||
        !Number.isSafeInteger(d.id) ||
        typeof d.method !== "string" ||
        d.method.length > 40 ||
        !Array.isArray(d.args)
      ) {
        return null;
      }
      return { type: "call", id: d.id, method: d.method, args: d.args };
    default:
      return null;
  }
}
