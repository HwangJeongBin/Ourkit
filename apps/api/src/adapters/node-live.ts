import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { LIVE_LIMITS } from "@ourkit/schema";
import { type WebSocket, WebSocketServer } from "ws";
import { errors } from "../lib/http";
import type { LiveHub, LivePeer } from "../lib/live";
import { type Room, type RoomSocket, createRoom } from "../lib/live-room";

/**
 * Node(개발·e2e)용 실시간 허브. 프로세스 메모리에 앱마다 방 하나를 둡니다.
 * HTTP 서버의 upgrade 이벤트를 handleUpgrade 로 넘기면, 요청을 평소처럼 API 앱(fetch)에 통과시켜
 * 권한을 확인한 뒤에만 WebSocket 으로 바꿉니다. 운영(Workers)은 Durable Object 가 같은 방 로직을 씁니다.
 */

/** handleUpgrade 가 API 앱에 넘기는 env. 라우트의 connect 가 여기에 확인된 신원을 남깁니다. */
interface NodeLiveEnv {
  incoming?: IncomingMessage;
}

/** 확인이 끝났다는 내부 표시. Node 의 Response 는 101 을 만들 수 없어 204 로 대신합니다. */
const ACCEPTED = 204;

export function createNodeLiveHub(now: () => number = Date.now) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  const rooms = new Map<string, { sockets: Set<RoomSocket>; room: Room }>();
  const pending = new WeakMap<IncomingMessage, LivePeer>();

  function roomOf(appId: string) {
    let r = rooms.get(appId);
    if (!r) {
      const sockets = new Set<RoomSocket>();
      r = { sockets, room: createRoom({ sockets: () => [...sockets], now }) };
      rooms.set(appId, r);
    }
    return r;
  }

  function attach(peer: LivePeer, ws: WebSocket) {
    const r = roomOf(peer.appId);
    const s: RoomSocket = {
      peer,
      send: (t) => ws.send(t),
      close: (code, reason) => ws.close(code, reason),
    };
    r.sockets.add(s);
    ws.on("message", (data, isBinary) => r.room.message(s, isBinary ? null : String(data)));
    ws.on("close", () => {
      r.sockets.delete(s);
      r.room.closed(s);
      if (r.sockets.size === 0) rooms.delete(peer.appId);
    });
    ws.on("error", () => {});
  }

  const hub: LiveHub = {
    async connect(c, peer) {
      const incoming = (c.env as NodeLiveEnv | undefined)?.incoming;
      if (!incoming) throw errors.unavailable("실시간 연결을 쓸 수 없어요.");
      if ((rooms.get(peer.appId)?.sockets.size ?? 0) >= LIVE_LIMITS.maxConnections) {
        throw errors.rateLimited();
      }
      pending.set(incoming, peer);
      return new Response(null, { status: ACCEPTED });
    },
    publish(change) {
      rooms.get(change.appId)?.room.publish(change);
    },
    disconnect(appId, target) {
      rooms.get(appId)?.room.disconnect(target);
    },
  };

  /** http.Server 의 "upgrade" 이벤트 처리. fetch 는 API 앱(createApp(...).fetch)입니다. */
  async function handleUpgrade(
    fetch: (req: Request, env: NodeLiveEnv) => Response | Promise<Response>,
    req: IncomingMessage,
    socket: Duplex,
    head: Buffer,
  ) {
    socket.on("error", () => {});
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers.set(k, v);
      else if (Array.isArray(v)) headers.set(k, v.join(", "));
    }
    let res: Response;
    try {
      res = await fetch(new Request(url, { method: "GET", headers }), { incoming: req });
    } catch {
      res = new Response(null, { status: 500 });
    }
    const peer = pending.get(req);
    pending.delete(req);
    if (!peer || res.status !== ACCEPTED) {
      const body = await res.text().catch(() => "");
      const lines = [
        `HTTP/1.1 ${res.status} ${res.statusText || "Error"}`,
        "Content-Type: application/json; charset=utf-8",
        `Content-Length: ${Buffer.byteLength(body)}`,
        "Connection: close",
      ];
      socket.end(`${lines.join("\r\n")}\r\n\r\n${body}`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => attach(peer, ws));
  }

  return { hub, handleUpgrade };
}
