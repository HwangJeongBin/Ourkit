import { DurableObject } from "cloudflare:workers";
import { type LivePeer, type LiveTarget, type RoomSocket, createRoom } from "@ourkit/api";
import { LIVE_LIMITS, LIVE_PING, LIVE_PONG } from "@ourkit/schema";
import { LIVE_PEER_HEADER } from "./adapters";
import type { Env } from "./env";

/**
 * 앱 하나의 실시간 방(⑫, docs/stage3-realtime-design.md 2장). 이름 = appId.
 * - 연결은 API 가 권한을 확인한 뒤에만 넘어오고(LIVE_PEER_HEADER), 방은 그 신원을 믿습니다.
 * - WebSocket Hibernation: 메시지가 없으면 잠들어 비용이 들지 않고, ping 은 깨우지 않고 자동으로 답합니다.
 * - 저장소를 쓰지 않습니다. 신원은 연결마다 serializeAttachment 로 붙여 두어 깨어나도 남습니다.
 * 방 규칙(멤버만 방, 크기·빈도 제한, 10분 재확인)은 apps/api 의 createRoom 과 같습니다.
 */
export class AppLive extends DurableObject<Env> {
  private readonly room = createRoom({
    sockets: () => this.ctx.getWebSockets().map((ws) => this.wrap(ws)),
    now: () => Date.now(),
  });

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  private wrap(ws: WebSocket): RoomSocket {
    return {
      peer: ws.deserializeAttachment() as LivePeer,
      send: (t) => ws.send(t),
      close: (code, reason) => ws.close(code, reason),
    };
  }

  override async fetch(req: Request): Promise<Response> {
    const path = new URL(req.url).pathname;
    if (path === "/connect") {
      const raw = req.headers.get(LIVE_PEER_HEADER);
      if (req.headers.get("upgrade")?.toLowerCase() !== "websocket" || !raw) {
        return new Response(null, { status: 400 });
      }
      if (this.ctx.getWebSockets().length >= LIVE_LIMITS.maxConnections) {
        return new Response(null, { status: 429 });
      }
      const peer = JSON.parse(decodeURIComponent(raw)) as LivePeer;
      const { 0: client, 1: server } = new WebSocketPair();
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment(peer);
      // 첫 메시지는 화면이 보내는 "hi" 에 답합니다(accept 직후 바로 보내지 않음).
      return new Response(null, { status: 101, webSocket: client });
    }
    if (req.method === "POST" && path === "/publish") {
      this.room.publish(await req.json());
      return new Response(null, { status: 204 });
    }
    if (req.method === "POST" && path === "/disconnect") {
      this.room.disconnect((await req.json()) as LiveTarget);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 404 });
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    this.room.message(this.wrap(ws), typeof message === "string" ? message : null);
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string) {
    this.left(ws, code, reason);
  }

  override webSocketError(ws: WebSocket) {
    this.left(ws, 1011, "error");
  }

  private left(ws: WebSocket, code: number, reason: string) {
    try {
      // 상대가 닫으면 이쪽도 닫아 마무리합니다(1005·1006 은 보낼 수 없는 코드라 1000 으로).
      ws.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      // 이미 닫힘
    }
    this.room.closed(this.wrap(ws));
  }
}
