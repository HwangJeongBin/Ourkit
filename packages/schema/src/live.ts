/**
 * 실시간(⑫, docs/stage3-realtime-design.md) 연결에서 주고받는 메시지.
 * 연결 주소: 멤버 /v1/apps/{appId}/live, 링크 참여자 /v1/l/{token}/live (WebSocket)
 * 서버는 "바뀜" 알림에 내용을 넣지 않습니다. 받은 쪽은 평소 API 로 다시 읽습니다.
 */
import { z } from "zod";

export const LIVE_LIMITS = {
  /** 이 시간이 지난 연결은 끊고, 다시 붙을 때 권한을 다시 확인합니다. */
  reauthMs: 10 * 60 * 1000,
  /** 앱 하나에 동시에 붙을 수 있는 연결 수 */
  maxConnections: 50,
  /** 신호 data 를 JSON 으로 바꿨을 때의 최대 바이트 */
  maxSignalBytes: 2048,
  /** 연결 하나가 1초에 보낼 수 있는 신호 수 */
  signalsPerSecond: 10,
} as const;

/**
 * 실시간 1회용 표(4-1, 설계 stage4 2장). 앱의 WebView 는 WebSocket 에 헤더를 못 붙이므로
 * POST …/live-ticket 으로 표를 받아 `…/live?ticket=` 으로 붙습니다. 60초 안에 한 번만 씁니다.
 */
export const LIVE_TICKET_TTL_MS = 60 * 1000;
export const LiveTicket = z.object({ ticket: z.string(), expiresAt: z.string() });
export type LiveTicket = z.infer<typeof LiveTicket>;

/** 연결을 살려 두는 확인. 서버(Durable Object)는 깨어나지 않고 바로 답합니다. */
export const LIVE_PING = '{"t":"ping"}';
export const LIVE_PONG = '{"t":"pong"}';

/** 연결이 끊긴 이유(close code) */
export const LIVE_CLOSE = {
  /** 권한을 다시 확인할 때가 됨: 바로 다시 붙으면 됨 */
  reauth: 4001,
  /** 앱이 지워졌거나 권한이 바뀜: 다시 붙어 보고 404 면 멈춤 */
  gone: 4003,
} as const;

export type LivePerson = { name: string; isMe: boolean };

export type LiveClientMessage =
  /** 연결이 열리면 처음 한 번 보냅니다. 서버는 hello(와 멤버면 people)로 답합니다. */
  | { t: "hi" }
  | { t: "ping" }
  /** 방 신호(공간 멤버만). 저장하지 않고 지금 있는 다른 연결에 전합니다. */
  | { t: "signal"; data: unknown };

export type LiveServerMessage =
  /** room: 방(지금 있는 사람·신호)을 쓸 수 있는지. 링크 참여자는 false */
  | { t: "hello"; room: boolean }
  | { t: "pong" }
  | { t: "changed"; target: "records" | "kv"; name: string }
  | { t: "people"; people: LivePerson[] }
  | { t: "signal"; data: unknown; from: LivePerson }
  | {
      t: "error";
      code: "bad_request" | "too_big" | "rate_limited" | "room_members_only";
      message: string;
    };
