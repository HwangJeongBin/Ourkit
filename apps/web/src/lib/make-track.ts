import type { SpaceKind } from "@ourkit/schema";
import { useEffect, useState } from "react";
import {
  type ExitReason,
  type MakeDeps,
  type MakeSession,
  answerExitReason,
  createMakeSession,
  sendStaleMakeExit,
  shouldAskExitReason,
} from "./make-track-core";
import { flushTracking, track, trackingEnabled } from "./track";

/** 'AI로 만들기' 사용 기록을 화면에 잇는 부분. 로직은 make-track-core.ts */

function deps(): MakeDeps {
  let store: Storage | null = null;
  try {
    // 기록을 끈 기기에서는 진행 상태도 저장하지 않고, 이유도 묻지 않음
    store = trackingEnabled() ? window.localStorage : null;
  } catch {}
  return {
    track: (ev, kind, agoMs) => track(ev, kind ? { spaceKind: kind } : undefined, agoMs),
    flush: () => flushTracking(true),
    now: Date.now,
    store,
  };
}

/** 앱을 열 때 한 번: 숨긴 채 끝나 버린 지난 만들기를 나간 것으로 남김 */
export function sendLeftMakeOnStart() {
  sendStaleMakeExit(deps());
}

let current: { space: string; session: MakeSession } | null = null;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * 'AI로 만들기' 화면이 떠 있는 동안의 기록 하나. 화면을 떠나면(다른 화면·페이지 닫음) 올리지 않았을 때
 * make_exit 을 남깁니다. 개발 모드(StrictMode)가 한 번 뗐다 다시 붙여도 나간 것으로 보지 않게
 * 떼는 일을 한 박자 미룹니다.
 */
export function useMakeSession(space: string, kind: SpaceKind): MakeSession {
  const [session] = useState(() => {
    if (current?.space === space && !current.session.left) return current.session;
    current?.session.leave();
    const s = createMakeSession(deps(), space, kind);
    current = { space, session: s };
    return s;
  });
  useEffect(() => {
    clearTimeout(leaveTimer);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") session.hidden();
      else session.visible();
    };
    const onPageHide = () => session.leave();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      leaveTimer = setTimeout(() => {
        session.leave();
        if (current?.session === session) current = null;
      }, 0);
    };
  }, [session]);
  return session;
}

/** 지난번에 올리지 않고 나갔으면 "어디서 막혔나요?"를 한 번 묻기 */
export function useExitReasonAsk(kind: SpaceKind) {
  const [ask, setAsk] = useState(() => shouldAskExitReason(deps()));
  const answer = (reason: ExitReason) => {
    answerExitReason(deps(), reason, kind);
    setAsk(false);
  };
  return { ask, answer };
}
