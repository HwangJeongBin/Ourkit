import { LIVE_CLOSE, LIVE_LIMITS, type LivePerson, type LiveServerMessage } from "@ourkit/schema";
import type { AppChange, LivePeer, LiveTarget } from "./live";

/**
 * 앱 하나의 방. 런타임과 무관한 순수 로직이라 Durable Object 와 Node 허브가 함께 씁니다.
 * - 링크 참여자는 "바뀜" 알림만 받습니다. 지금 있는 사람·신호는 공간 멤버만 주고받습니다.
 * - 권한을 확인한 지 reauthMs 가 지난 연결은 무엇이든 보내기 전에 끊습니다(다시 붙으며 재확인).
 * - 화면에는 이름과 isMe 만 보냅니다. 사용자 id 는 보내지 않습니다.
 */
export interface RoomSocket {
  peer: LivePeer;
  send(text: string): void;
  close(code: number, reason: string): void;
}

const enc = new TextEncoder();
const bytes = (s: string) => enc.encode(s).length;

export function createRoom(opts: { sockets(): RoomSocket[]; now(): number }) {
  /** 연결별 신호 빈도(1초 창). Durable Object 가 잠들면 비워지는 느슨한 제한입니다. */
  const rates = new Map<string, { sec: number; n: number }>();

  const fresh = (s: RoomSocket) => opts.now() - s.peer.at < LIVE_LIMITS.reauthMs;
  const send = (s: RoomSocket, m: LiveServerMessage) => {
    try {
      s.send(JSON.stringify(m));
    } catch {
      // 이미 닫힌 연결
    }
  };
  const closeQuietly = (s: RoomSocket, code: number, reason: string) => {
    try {
      s.close(code, reason);
    } catch {
      // 이미 닫힌 연결
    }
  };

  /** 지금 살아 있는 연결. 오래된 연결은 여기서 끊습니다. */
  function alive(excludeId?: string) {
    const out: RoomSocket[] = [];
    for (const s of opts.sockets()) {
      if (s.peer.id === excludeId) continue;
      if (fresh(s)) out.push(s);
      else closeQuietly(s, LIVE_CLOSE.reauth, "reauth");
    }
    return out;
  }

  const person = (from: LivePeer, to: LivePeer): LivePerson => ({
    name: from.name,
    isMe: from.who === to.who,
  });

  function broadcastPeople(excludeId?: string) {
    const members = alive(excludeId).filter((s) => s.peer.kind === "member");
    // 한 사람이 여러 기기·창으로 들어와도 한 번만
    const seen = new Map<string, LivePeer>();
    for (const s of members) if (!seen.has(s.peer.who)) seen.set(s.peer.who, s.peer);
    for (const s of members) {
      send(s, { t: "people", people: [...seen.values()].map((p) => person(p, s.peer)) });
    }
  }

  const error = (
    s: RoomSocket,
    code: Extract<LiveServerMessage, { t: "error" }>["code"],
    message: string,
  ) => send(s, { t: "error", code, message });

  function signal(s: RoomSocket, data: unknown) {
    if (s.peer.kind !== "member") {
      return error(s, "room_members_only", "방은 공간 멤버만 쓸 수 있어요.");
    }
    const json = JSON.stringify(data);
    if (json === undefined) return error(s, "bad_request", "보낼 내용(data)이 필요해요.");
    if (bytes(json) > LIVE_LIMITS.maxSignalBytes) {
      return error(s, "too_big", `신호는 ${LIVE_LIMITS.maxSignalBytes}바이트까지 보낼 수 있어요.`);
    }
    const sec = Math.floor(opts.now() / 1000);
    const r = rates.get(s.peer.id);
    if (r && r.sec === sec) {
      if (r.n >= LIVE_LIMITS.signalsPerSecond) {
        return error(s, "rate_limited", "신호를 너무 자주 보내고 있어요.");
      }
      r.n++;
    } else rates.set(s.peer.id, { sec, n: 1 });
    for (const to of alive(s.peer.id)) {
      if (to.peer.kind === "member") send(to, { t: "signal", data, from: person(s.peer, to.peer) });
    }
  }

  return {
    message(s: RoomSocket, raw: string | null) {
      if (!fresh(s)) return closeQuietly(s, LIVE_CLOSE.reauth, "reauth");
      // 신호 2KB + 감싸는 글자. 이보다 크면 해석하지 않습니다.
      if (raw === null || raw.length > LIVE_LIMITS.maxSignalBytes * 2) {
        return error(s, "too_big", "메시지가 너무 커요.");
      }
      let m: { t?: unknown; data?: unknown };
      try {
        m = JSON.parse(raw);
      } catch {
        return error(s, "bad_request", "JSON 메시지가 필요해요.");
      }
      if (!m || typeof m !== "object") return error(s, "bad_request", "JSON 메시지가 필요해요.");
      switch (m.t) {
        case "hi":
          send(s, { t: "hello", room: s.peer.kind === "member" });
          if (s.peer.kind === "member") broadcastPeople();
          return;
        case "ping":
          return send(s, { t: "pong" });
        case "signal":
          return signal(s, m.data);
        default:
          return error(s, "bad_request", "알 수 없는 메시지예요.");
      }
    },
    /** 연결이 닫힌 뒤. 닫힌 연결이 아직 목록에 남아 있어도 빼고 셉니다. */
    closed(s: RoomSocket) {
      rates.delete(s.peer.id);
      if (s.peer.kind === "member") broadcastPeople(s.peer.id);
    },
    publish(change: Pick<AppChange, "target" | "name">) {
      for (const s of alive()) send(s, { t: "changed", target: change.target, name: change.name });
    },
    disconnect(target: LiveTarget = {}) {
      for (const s of opts.sockets()) {
        if (target.kind && s.peer.kind !== target.kind) continue;
        if (target.who && s.peer.who !== target.who) continue;
        closeQuietly(s, LIVE_CLOSE.gone, "gone");
      }
    },
  };
}

export type Room = ReturnType<typeof createRoom>;
