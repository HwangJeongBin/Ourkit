import type { Context } from "hono";
import type { AppEnv } from "../types";
import { errors } from "./http";

/**
 * 실시간(⑫, docs/stage3-realtime-design.md). 앱마다 방 하나가 연결을 모아 두고
 * - 쓰기 API 가 끝나면 publish 로 "바뀜"(내용 없음)을 전하고,
 * - 공간 멤버끼리 지금 있는 사람·저장하지 않는 신호를 주고받습니다.
 * 운영은 Durable Object(apps/worker), 개발·테스트는 Node 메모리 허브(adapters/node-live)입니다.
 */

export interface AppChange {
  appId: string;
  spaceId: string;
  /** 바뀐 저장소 */
  target: "records" | "kv";
  /** records 면 컬렉션 이름, kv 면 키 */
  name: string;
  at: Date;
}

/** 연결 하나의 신원. API 가 권한을 확인한 뒤에만 만들고, 방은 이것을 그대로 믿습니다. */
export interface LivePeer {
  /** 연결마다 새로 만드는 id */
  id: string;
  appId: string;
  kind: "member" | "link";
  /** 사용자 id 또는 참여자 id. 화면에는 보내지 않습니다. */
  who: string;
  name: string;
  /** 권한을 확인한 시각(ms) */
  at: number;
}

/** 끊을 연결 고르기. 비우면 그 앱의 모든 연결 */
export interface LiveTarget {
  kind?: LivePeer["kind"];
  who?: string;
}

export interface LiveHub {
  /** 권한을 확인한 연결 요청을 방에 붙입니다. */
  connect(c: Context<AppEnv>, peer: LivePeer): Promise<Response>;
  publish(change: AppChange): Promise<void> | void;
  /** 앱 삭제·탈퇴·링크 변경처럼 권한이 바뀌었을 때 연결을 끊습니다(다시 붙으면 권한을 다시 확인). */
  disconnect(appId: string, target?: LiveTarget): Promise<void> | void;
}

/** 실시간을 쓰지 않는 환경. 화면은 다시 불러오기 방식으로 돌아갑니다. */
export const noLiveHub: LiveHub = {
  connect: async () => {
    throw errors.unavailable("실시간 연결을 쓸 수 없어요.");
  },
  publish() {},
  disconnect() {},
};

/**
 * 응답을 막지 않고 뒤에서 처리합니다. Workers 는 waitUntil 로 응답 뒤까지 살려 두고,
 * 실패해도 쓰기 결과에는 영향을 주지 않습니다(화면은 다시 불러오기로 따라잡음).
 */
export function inBackground(c: Context, work: Promise<void> | void) {
  if (!work) return;
  const p = work.catch((e) => console.error("[live] 알림 실패", e));
  try {
    c.executionCtx.waitUntil(p);
  } catch {
    // executionCtx 가 없는 런타임(Node)은 기다릴 필요가 없습니다.
  }
}
