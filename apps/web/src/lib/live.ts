import { LIVE_CLOSE, LIVE_PING, type LivePerson, type LiveServerMessage } from "@ourkit/schema";
import { createContext, useContext, useEffect, useState } from "react";
import { API_ORIGIN, api, linkApi } from "../api";
import { IS_APP } from "./native";

/**
 * 실시간 연결(⑫, docs/stage3-realtime-design.md 2장). 앱 화면마다 WebSocket 하나를 부모 화면이 맡습니다.
 * - 받는 것: "바뀜"(내용 없음, 받은 쪽이 평소 API 로 다시 읽음), 지금 있는 사람, 짧은 신호
 * - 끊기면 1초 → 최대 30초 간격으로 다시 붙고, 다시 붙으면 "reconnected" 로 놓친 것을 따라잡게 합니다.
 * - 화면이 숨으면 닫고(휴대폰 배터리·무료 한도), 돌아오면 다시 붙습니다.
 * - 쿠키로 인증합니다(브라우저 WebSocket 은 헤더를 붙일 수 없음). 서버가 Origin 을 확인합니다.
 */

export type LiveStatus = "connecting" | "open" | "closed";

export interface LiveEvents {
  changed: (target: "records" | "kv", name: string) => void;
  /** 끊겼다가 다시 붙음: 그사이 놓친 바뀜이 있을 수 있음 */
  reconnected: () => void;
  status: (s: LiveStatus) => void;
  people: (people: LivePerson[]) => void;
  signal: (data: unknown, from: LivePerson) => void;
  error: (code: string, message: string) => void;
}

export interface LiveChannel {
  status(): LiveStatus;
  /** 방을 쓸 수 있는지(공간 멤버). 첫 hello 전에는 null */
  room(): boolean | null;
  /** 마지막으로 받은 "지금 있는 사람"(방을 쓸 수 있을 때). 연결이 끊기면 null */
  people(): LivePerson[] | null;
  on<K extends keyof LiveEvents>(event: K, fn: LiveEvents[K]): () => void;
  /** 방 신호(공간 멤버만, 저장하지 않음). 연결이 없으면 false */
  send(data: unknown): boolean;
  close(): void;
}

/** 주기 ping(서버가 깨지 않고 자동 응답). 중간 장비가 조용한 연결을 끊지 않게 합니다. */
export const LIVE_PING_MS = 30_000;
export const LIVE_RETRY_MIN_MS = 1_000;
export const LIVE_RETRY_MAX_MS = 30_000;

interface Env {
  WebSocket: new (url: string) => WebSocket;
  document?: Pick<Document, "visibilityState" | "addEventListener" | "removeEventListener">;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  setInterval: typeof setInterval;
  clearInterval: typeof clearInterval;
  random: () => number;
}

const browserEnv = (): Env => ({
  WebSocket: globalThis.WebSocket,
  document: globalThis.document,
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearTimeout: globalThis.clearTimeout.bind(globalThis),
  setInterval: globalThis.setInterval.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
  random: Math.random,
});

/** API 경로(/v1/...)를 ws(s):// 주소로. API_ORIGIN 이 비면(운영: 화면과 같은 주소) 지금 주소 기준 */
export function liveUrl(path: string, origin = API_ORIGIN, here = globalThis.location?.href) {
  const u = new URL(path, origin || here);
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

/**
 * 앱(4-2)은 WebSocket 에 쿠키·헤더를 못 붙이므로, 붙을 때마다 60초 1회용 표를 받아 `?ticket=` 으로 붙습니다.
 * 웹은 그대로 주소만(쿠키로 확인).
 */
export function liveTarget(path: string): string | (() => Promise<string>) {
  const url = liveUrl(path);
  if (!IS_APP) return url;
  const m = /^\/v1\/(apps|l)\/([^/]+)\/live$/.exec(path);
  if (!m) return url;
  const [, kind, id] = m as unknown as [string, string, string];
  return async () => {
    const { ticket } =
      kind === "apps" ? await api.apps.liveTicket(id) : await linkApi(id).liveTicket();
    return `${url}?ticket=${encodeURIComponent(ticket)}`;
  };
}

/** url: 고정 주소, 또는 붙을 때마다 주소를 새로 받는 함수(앱의 1회용 표) */
export function createLive(
  url: string | (() => Promise<string>),
  env: Env = browserEnv(),
): LiveChannel {
  type Fns = { [K in keyof LiveEvents]: Set<LiveEvents[K]> };
  const fns: Fns = {
    changed: new Set(),
    reconnected: new Set(),
    status: new Set(),
    people: new Set(),
    signal: new Set(),
    error: new Set(),
  };
  const emit = <K extends keyof LiveEvents>(k: K, ...args: Parameters<LiveEvents[K]>) => {
    for (const f of fns[k]) {
      try {
        (f as (...a: Parameters<LiveEvents[K]>) => void)(...args);
      } catch (e) {
        console.error("[live] 처리 실패", e);
      }
    }
  };

  let ws: WebSocket | null = null;
  let status: LiveStatus = "closed";
  let room: boolean | null = null;
  let people: LivePerson[] | null = null;
  let stopped = false;
  let everOpened = false;
  let retryMs = LIVE_RETRY_MIN_MS;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let fetching = false;
  let ping: ReturnType<typeof setInterval> | null = null;

  const setStatus = (s: LiveStatus) => {
    if (s === status) return;
    status = s;
    emit("status", s);
  };
  const hidden = () => env.document?.visibilityState === "hidden";

  function onMessage(raw: unknown) {
    if (typeof raw !== "string") return;
    let m: LiveServerMessage;
    try {
      m = JSON.parse(raw);
    } catch {
      return;
    }
    switch (m.t) {
      case "hello":
        room = m.room;
        retryMs = LIVE_RETRY_MIN_MS;
        setStatus("open");
        if (everOpened) emit("reconnected");
        everOpened = true;
        return;
      case "changed":
        return emit("changed", m.target, m.name);
      case "people":
        people = m.people;
        return emit("people", m.people);
      case "signal":
        return emit("signal", m.data, m.from);
      case "error":
        return emit("error", m.code, m.message);
    }
  }

  function cleanup() {
    if (ping) env.clearInterval(ping);
    ping = null;
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close(1000);
      } catch {
        // 이미 닫힘
      }
    }
    ws = null;
  }

  function connect() {
    if (retry) env.clearTimeout(retry);
    retry = null;
    if (stopped || ws || fetching || hidden()) return;
    setStatus("connecting");
    if (typeof url === "string") return open(url);
    fetching = true;
    url().then(
      (u) => {
        fetching = false;
        if (!stopped && !ws) open(u);
      },
      () => {
        fetching = false;
        if (!stopped) schedule();
      },
    );
  }

  function open(u: string) {
    let s: WebSocket;
    try {
      s = new env.WebSocket(u);
    } catch {
      return schedule();
    }
    ws = s;
    s.onopen = () => {
      s.send('{"t":"hi"}');
      ping = env.setInterval(() => {
        try {
          s.send(LIVE_PING);
        } catch {
          // 닫히는 중
        }
      }, LIVE_PING_MS);
    };
    s.onmessage = (e) => onMessage(e.data);
    s.onerror = () => {};
    s.onclose = (e) => {
      cleanup();
      room = null;
      people = null;
      setStatus("closed");
      // 권한을 다시 확인할 때가 되어 끊긴 것이면 바로 다시 붙습니다.
      if (e.code === LIVE_CLOSE.reauth) retryMs = LIVE_RETRY_MIN_MS;
      schedule();
    };
  }

  function schedule() {
    if (stopped || retry || hidden()) return;
    // 여러 사람이 한꺼번에 다시 붙지 않게 조금씩 흩뜨립니다.
    const wait = Math.round(retryMs * (0.75 + env.random() * 0.5));
    retryMs = Math.min(retryMs * 2, LIVE_RETRY_MAX_MS);
    retry = env.setTimeout(connect, wait);
  }

  const onVisibility = () => {
    if (hidden()) {
      if (retry) env.clearTimeout(retry);
      retry = null;
      cleanup();
      room = null;
      people = null;
      setStatus("closed");
    } else {
      retryMs = LIVE_RETRY_MIN_MS;
      connect();
    }
  };
  env.document?.addEventListener("visibilitychange", onVisibility);
  connect();

  return {
    status: () => status,
    room: () => room,
    people: () => people,
    on(event, fn) {
      (fns[event] as Set<typeof fn>).add(fn);
      return () => {
        (fns[event] as Set<typeof fn>).delete(fn);
      };
    },
    send(data) {
      if (!ws || status !== "open") return false;
      try {
        ws.send(JSON.stringify({ t: "signal", data }));
        return true;
      } catch {
        return false;
      }
    },
    close() {
      stopped = true;
      if (retry) env.clearTimeout(retry);
      retry = null;
      env.document?.removeEventListener("visibilitychange", onVisibility);
      cleanup();
      setStatus("closed");
    },
  };
}

/** 앱 화면의 실시간 연결. 엔진 화면(useCollection)과 HTML 실행 칸이 꺼내 씁니다. 없으면 다시 불러오기만. */
export const LiveContext = createContext<LiveChannel | null>(null);
export const useLiveChannel = () => useContext(LiveContext);

/** 멤버: /v1/apps/:id/live, 링크 참여자: /v1/l/:token/live. path 가 null 이면 연결하지 않음 */
export function useLive(path: string | null): LiveChannel | null {
  const [live, setLive] = useState<LiveChannel | null>(null);
  useEffect(() => {
    if (!path || typeof WebSocket === "undefined") return;
    const ch = createLive(liveTarget(path));
    setLive(ch);
    return () => {
      ch.close();
      setLive(null);
    };
  }, [path]);
  return live;
}

/** 연결 상태(다시 불러오기 간격을 정할 때) */
export function useLiveStatus(live: LiveChannel | null): LiveStatus {
  const [s, setS] = useState<LiveStatus>(live?.status() ?? "closed");
  useEffect(() => {
    if (!live) {
      setS("closed");
      return;
    }
    setS(live.status());
    return live.on("status", setS);
  }, [live]);
  return s;
}
