import { LIVE_TICKET_TTL_MS, type LiveTicket, PARTICIPANT_HEADER } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { readBearer, readParticipantSecret, requireUser } from "../auth/middleware";
import { users } from "../db/schema";
import { HttpError, errors } from "../lib/http";
import { randomToken } from "../lib/tokens";
import {
  type AppAccess,
  type ParticipantPrincipal,
  blockSurpriseHero,
  participantName,
  resolveLinkAccess,
  resolveMemberAccess,
  resolveParticipantById,
} from "../services/app-access";
import { consumeTicket, issueTicket } from "../services/tickets";
import type { AppEnv, Deps } from "../types";

/** 1회용 표에 담는 신원. 표를 낼 때 관문을 한 번 지났고, 붙을 때 다시 확인합니다. */
type LivePayload =
  | { kind: "member"; userId: string }
  | { kind: "link"; participantId: string; userId: string | null };

const ticketInvalid = () =>
  new HttpError(401, "ticket_invalid", "연결 표가 없거나 이미 썼어요. 다시 받아 주세요.");

/**
 * 실시간 연결(⑫, docs/stage3-realtime-design.md 3장). WebSocket 업그레이드 요청을
 * 데이터 API 와 같은 관문(resolveMemberAccess·resolveLinkAccess)으로 확인한 뒤에만 방에 붙입니다.
 * 방(Durable Object)에는 확인된 신원만 넘기고, 방은 그것을 믿습니다.
 *
 * 앱(4-1, 설계 stage4 2장)은 WebSocket 에 헤더를 못 붙이므로 POST …/live-ticket 으로 60초 1회용 표를 받아
 * `?ticket=` 으로 붙습니다. 표는 해시로만 저장하고 붙는 순간 지웁니다.
 */
export function liveRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();
  const allowed = new Set(deps.config.allowedOrigins);

  function requireUpgrade(c: Context<AppEnv>) {
    if (c.req.header("upgrade")?.toLowerCase() !== "websocket") {
      throw new HttpError(426, "bad_request", "WebSocket 연결이 필요합니다.");
    }
  }

  /**
   * 브라우저가 자동으로 붙이는 쿠키로 인증할 때는 다른 사이트에서 연결하지 못하게(CSWSH) Origin 을 봅니다.
   * WebSocket 은 CORS 를 거치지 않으므로 GET 이어도 여기서 막아야 합니다.
   * Bearer·참여자 헤더·1회용 표는 페이지 스크립트가 남의 것을 붙일 수 없는 값이라 검사하지 않습니다.
   */
  function guard(c: Context<AppEnv>, byCookie: boolean) {
    requireUpgrade(c);
    if (!byCookie) return;
    const origin = c.req.header("origin");
    if (!origin || !allowed.has(origin)) {
      throw new HttpError(403, "invalid_origin", "허용되지 않은 출처의 요청입니다.");
    }
  }

  /** 업그레이드를 먼저 확인한 뒤(잘못된 요청이 표를 태우지 않게) 표를 씁니다. */
  async function useTicket(c: Context<AppEnv>, ticket: string) {
    requireUpgrade(c);
    const t = await consumeTicket(c.var.db, "live", ticket, deps.now());
    if (!t?.appId) throw ticketInvalid();
    return { appId: t.appId, payload: t.payload as LivePayload };
  }

  const issue = async (
    c: Context<AppEnv>,
    appId: string,
    payload: LivePayload,
  ): Promise<LiveTicket> => {
    const { ticket, expiresAt } = await issueTicket(c.var.db, {
      purpose: "live",
      appId,
      payload,
      now: deps.now(),
      ttlMs: LIVE_TICKET_TTL_MS,
    });
    return { ticket, expiresAt: expiresAt.toISOString() };
  };

  async function connectMember(c: Context<AppEnv>, appId: string, userId: string) {
    const a = await resolveMemberAccess(c.var.db, appId, userId, deps.now());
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
  }

  function connectLink(c: Context<AppEnv>, a: AppAccess<ParticipantPrincipal>) {
    return deps.live.connect(c, {
      id: randomToken(),
      appId: a.appId,
      kind: "link",
      who: a.principal.participantId,
      name: participantName(a.principal),
      at: deps.now().getTime(),
    });
  }

  r.post("/apps/:appId/live-ticket", async (c) => {
    const { userId } = requireUser(c);
    const a = await resolveMemberAccess(c.var.db, c.req.param("appId"), userId, deps.now());
    return c.json(await issue(c, a.appId, { kind: "member", userId }));
  });

  r.get("/apps/:appId/live", async (c) => {
    const appId = c.req.param("appId");
    const ticket = c.req.query("ticket");
    if (ticket !== undefined) {
      const { appId: ticketApp, payload: p } = await useTicket(c, ticket);
      // 표를 받은 앱과 주소의 앱이 같아야 하고, 그 앱의 멤버인지 지금 다시 확인
      if (p.kind !== "member" || ticketApp !== appId) throw ticketInvalid();
      return connectMember(c, appId, p.userId);
    }
    guard(c, !readBearer(c.req.header("authorization")));
    const { userId } = requireUser(c);
    return connectMember(c, appId, userId);
  });

  r.post("/l/:token/live-ticket", async (c) => {
    const a = await resolveLinkAccess(
      c.var.db,
      c.req.param("token"),
      readParticipantSecret(deps, c),
    );
    const userId = c.var.auth?.userId ?? null;
    blockSurpriseHero(a.app, userId, deps.now());
    if (!(await deps.rateLimiter.take(`pw:${a.principal.participantId}`, "participantWrite"))) {
      throw errors.rateLimited();
    }
    return c.json(
      await issue(c, a.appId, { kind: "link", participantId: a.principal.participantId, userId }),
    );
  });

  r.get("/l/:token/live", async (c) => {
    const token = c.req.param("token");
    const ticket = c.req.query("ticket");
    if (ticket !== undefined) {
      const { appId: ticketApp, payload: p } = await useTicket(c, ticket);
      if (p.kind !== "link") throw ticketInvalid();
      // 링크가 지금도 열려 있고(꺼짐·신고 닫힘·재발급이면 거부) 주소의 링크와 같아야 함
      const a = await resolveParticipantById(c.var.db, ticketApp, p.participantId);
      if (a.link?.token !== token) throw ticketInvalid();
      blockSurpriseHero(a.app, p.userId, deps.now());
      return connectLink(c, a);
    }
    const header = c.req.header(PARTICIPANT_HEADER);
    guard(c, header === undefined);
    const a = await resolveLinkAccess(c.var.db, token, readParticipantSecret(deps, c));
    blockSurpriseHero(a.app, c.var.auth?.userId, deps.now());
    return connectLink(c, a);
  });

  return r;
}
