import { type EngineId, type TrackedEvent, errorSig } from "@ourkit/schema";
import type { TrackContext } from "./track-core";

/**
 * 앱 한 번 열기의 사용 기록(설계 docs/usage-logging-design.md 2장 app_*·push_open, 2-4).
 * 브라우저에 기대지 않는 부분만 두어 테스트합니다.
 * - app_open: 화면이 앱을 그릴 수 있게 된 때 한 번(HTML 앱은 실행 칸이 다 뜬 때). load_ms 는 화면에 들어온 뒤부터.
 * - app_run_error: 실행 중 오류. 같은 오류는 한 번, 한 번 열 때 최대 RUN_ERRORS_MAX 개.
 * - sdk_fail: 연결 다리(window.ourkit) 호출 실패. 같은 함수·코드는 한 번, 최대 SDK_FAILS_MAX 개.
 * 앱 코드가 오류를 끝없이 내도 기록이 넘치지 않게 개수를 묶습니다.
 */

export const RUN_ERRORS_MAX = 5;
export const SDK_FAILS_MAX = 10;
/** 알림을 누른 뒤 이 시간 안에 그 화면을 열면 알림으로 들어온 것으로 봅니다 */
export const PUSH_VIA_MS = 15_000;

const CODE = /^[a-z][a-z0-9_-]{0,39}$/;
const METHOD = /^[a-z][a-zA-Z.]{0,39}$/;

type Via = Extract<TrackedEvent, { name: "app_open" }>["props"]["via"];

export interface AppRunDeps {
  track: (ev: TrackedEvent, ctx?: TrackContext) => void;
  /** 단조 시계(performance.now) */
  now: () => number;
}

export interface AppRunInfo {
  engine: EngineId;
  /** 템플릿 id, 직접 만든 앱이면 null */
  templateId: string | null;
  via: Via;
}

/** startedAt: 화면에 들어온 때(앱 정보를 받기 전부터 잼). 없으면 지금 */
export function createAppRunLog(deps: AppRunDeps, info: AppRunInfo, startedAt = deps.now()) {
  const ctx: TrackContext = { template: info.templateId ?? "user" };
  let opened = false;
  const errors = new Set<string>();
  const fails = new Set<string>();
  return {
    /** 앱이 화면에 다 뜸. 다시 불러와도(표 만료) 처음 한 번만 */
    opened() {
      if (opened) return;
      opened = true;
      const load_ms = Math.max(0, Math.round(deps.now() - startedAt));
      deps.track({ name: "app_open", props: { engine: info.engine, via: info.via, load_ms } }, ctx);
    },
    /** 실행 칸의 오류. console(콘솔에 찍은 글)은 오류가 아니므로 빼고 */
    runError(kind: string, message: string) {
      if (kind === "console" || !CODE.test(kind)) return;
      const sig = errorSig(message);
      const key = `${kind}:${sig}`;
      if (errors.has(key) || errors.size >= RUN_ERRORS_MAX) return;
      errors.add(key);
      deps.track({ name: "app_run_error", props: { kind, sig } }, ctx);
    },
    /** 연결 다리 호출 실패. 함수 이름은 앱 코드가 보낸 것이라 모양이 맞을 때만 그대로 */
    sdkFail(method: string, code: string) {
      const m = METHOD.test(method) ? method : "unknown";
      const c = CODE.test(code) ? code : "error";
      const key = `${m}:${c}`;
      if (fails.has(key) || fails.size >= SDK_FAILS_MAX) return;
      fails.add(key);
      deps.track({ name: "sdk_fail", props: { method: m, code: c } }, ctx);
    },
  };
}

export type AppRunLog = ReturnType<typeof createAppRunLog>;

/** 알림 데이터의 종류. 예전 알림(kind 없음)은 경로로 짐작 */
export function pushKind(path: string, kind: unknown): string {
  if (typeof kind === "string" && CODE.test(kind)) return kind;
  if (path.startsWith("/a/")) return "app";
  if (path.startsWith("/s/")) return "member";
  return "other";
}

/** 알림으로 들어온 경로를 잠깐 기억해, 그 화면이 연 앱을 via=push 로 남깁니다 */
export function createPushVia(now: () => number) {
  let last: { path: string; at: number } | null = null;
  return {
    note(path: string) {
      last = { path, at: now() };
    },
    /** 이 경로를 방금 알림으로 열었나(StrictMode 가 두 번 물어도 같은 답이 나오게 지우지 않음) */
    was(path: string): boolean {
      return last !== null && last.path === path && now() - last.at <= PUSH_VIA_MS;
    },
  };
}
