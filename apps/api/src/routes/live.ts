import { PARTICIPANT_COOKIE, PARTICIPANT_HEADER } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { readBearer, requireUser } from "../auth/middleware";
import { users } from "../db/schema";
import { HttpError } from "../lib/http";
import { randomToken } from "../lib/tokens";
import {
  blockSurpriseHero,
  participantName,
  resolveLinkAccess,
  resolveMemberAccess,
} from "../services/app-access";
import type { AppEnv, Deps } from "../types";

/**
 * 실시간 연결(⑫, docs/stage3-realtime-design.md 3장). WebSocket 업그레이드 요청을
 * 데이터 API 와 같은 관문(resolveMemberAccess·resolveLinkAccess)으로 확인한 뒤에만 방에 붙입니다.
 * 방(Durable Object)에는 확인된 신원만 넘기고, 방은 그것을 믿습니다.
 */
export function liveRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();
  const allowed = new Set(deps.config.allowedOrigins);

  /**
   * 브라우저가 자동으로 붙이는 쿠키로 인증할 때는 다른 사이트에서 연결하지 못하게(CSWSH) Origin 을 봅니다.
   * WebSocket 은 CORS 를 거치지 않으므로 GET 이어도 여기서 막아야 합니다.
   * Bearer·참여자 헤더는 페이지 스크립트가 붙일 수 없는 값이라 검사하지 않습니다.
   */
  function guard(c: Context<AppEnv>, byCookie: boolean) {
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      throw new HttpError(426, "bad_request", "WebSocket 연결이 필요합니다.");
    }
    if (!byCookie) return;
    const origin = c.req.header("origin");
    if (!origin || !allowed.has(origin)) {
      throw new HttpError(403, "invalid_origin", "허용되지 않은 출처의 요청입니다.");
    }
  }

  r.get("/apps/:appId/live", async (c) => {
    guard(c, !readBearer(c.req.header("authorization")));
    const { userId } = requireUser(c);
    const a = await resolveMemberAccess(c.var.db, c.req.param("appId"), userId, deps.now());
    const [u] = await c.var.db
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    return deps.live.connect(c, {
      id: randomToken(),
      appId: a.appId,
      kind: "member",
      who: userId,
      name: u?.name ?? "멤버",
      at: deps.now().getTime(),
    });
  });

  r.get("/l/:token/live", async (c) => {
    const header = c.req.header(PARTICIPANT_HEADER);
    guard(c, header === undefined);
    const secret =
      header !== undefined ? (header === "new" ? null : header) : getCookie(c, PARTICIPANT_COOKIE);
    const a = await resolveLinkAccess(c.var.db, c.req.param("token"), secret ?? null);
    blockSurpriseHero(a.app, c.var.auth?.userId, deps.now());
    return deps.live.connect(c, {
      id: randomToken(),
      appId: a.appId,
      kind: "link",
      who: a.principal.participantId,
      name: participantName(a.principal),
      at: deps.now().getTime(),
    });
  });

  return r;
}
