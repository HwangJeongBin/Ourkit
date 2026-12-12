import { useMemo } from "react";
import {
  type AppRunInfo,
  type AppRunLog,
  createAppRunLog,
  createPushVia,
  pushKind,
} from "./app-track-core";
import { track } from "./track";

export type { AppRunLog };

/** 화면이 바뀌는 순간과 알림 누름을 잇는 기억(앱 전체에 하나) */
const pushVia = createPushVia(() => performance.now());

/** 알림을 눌러 들어옴: push_open 을 남기고, 그 화면이 연 앱은 via=push 로 */
export function notePushOpen(path: string, kind: unknown) {
  pushVia.note(path);
  track({ name: "push_open", props: { kind: pushKind(path, kind) } });
}

/** 이 경로를 방금 알림으로 열었나 */
export function openedFromPush(path: string): boolean {
  return pushVia.was(path);
}

/**
 * 앱 한 번 열기의 기록. 화면에 들어온 순간(key 가 바뀐 순간)부터 시간을 잽니다.
 * engine·template 은 앱 정보를 받은 뒤에야 알므로, 받은 뒤 start(info) 로 이어 붙입니다.
 */
export function useAppRunLog(key: string) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: key 가 바뀌면 새로 엶
  return useMemo(() => {
    const startedAt = performance.now();
    let log: AppRunLog | null = null;
    return {
      /** 앱 정보를 받으면 한 번. 다시 불러도 처음 것을 씁니다 */
      start(info: AppRunInfo): AppRunLog {
        log ??= createAppRunLog({ track, now: () => performance.now() }, info, startedAt);
        return log;
      },
    };
  }, [key]);
}
