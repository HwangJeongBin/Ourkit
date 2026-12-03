import {
  CreateAppInput,
  ENGINES,
  JoinLinkInput,
  KvScope,
  PARTICIPANT_COOKIE,
  PARTICIPANT_HEADER,
  PutKvInput,
  UpdateAppInput,
  UpdateLinkInput,
  linkWriteNeedsNickname,
} from "@ourkit/schema";
import { and, eq, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { requireUser } from "../auth/middleware";
import { appLinks, linkParticipants } from "../db/schema";
import { clientIp } from "../lib/client-ip";
import { errors, parseJson } from "../lib/http";
import { RATE_RULES } from "../lib/rate-limit";
import { hashToken, randomToken } from "../lib/tokens";
import {
  type AppAccess,
  findOpenLink,
  findParticipant,
  participantName,
  resolveLinkAccess,
  resolveMemberAccess,
} from "../services/app-access";
import {
  addEditor,
  createApp,
  deleteApp,
  getApp,
  getLinkSettings,
  listApps,
  listEditors,
  removeEditor,
  rotateLink,
  updateApp,
  updateLinkSettings,
} from "../services/apps";
import {
  addRecord,
  deleteRecord,
  getKv,
  listRecords,
  putKv,
  updateRecord,
} from "../services/records";
import type { AppEnv, Deps } from "../types";

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function parseScope(v: string) {
  const r = KvScope.safeParse(v);
  if (!r.success) throw errors.notFound();
  return r.data;
}

function parseLimit(v: string | undefined) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isInteger(n)) throw errors.badRequest("limit 은 정수여야 합니다.");
  return n;
}

/**
 * 앱 데이터 라우트(SDK 표면). 멤버(/apps/:appId/data)와 링크 참여자(/l/:token/data)가 같은 핸들러를 쓰고,
 * 누가 접근하는지는 resolve 가 정합니다.
 */
function dataRoutes(deps: Deps, resolve: (c: Context<AppEnv>) => Promise<AppAccess>) {
  const { db } = deps;
  const r = new Hono<AppEnv>();

  r.get("/kv/:scope/:key", async (c) => {
    const a = await resolve(c);
    return c.json(await getKv(db, a, parseScope(c.req.param("scope")), c.req.param("key")));
  });
  r.put("/kv/:scope/:key", async (c) => {
    const a = await resolve(c);
    const { value } = await parseJson(c, PutKvInput);
    return c.json(
      await putKv(db, a, parseScope(c.req.param("scope")), c.req.param("key"), value, deps.now()),
    );
  });

  r.get("/collections/:name", async (c) => {
    const a = await resolve(c);
    return c.json(
      await listRecords(db, a, c.req.param("name"), {
        after: c.req.query("after") || undefined,
        limit: parseLimit(c.req.query("limit")),
      }),
    );
  });
  r.post("/collections/:name", async (c) => {
    const a = await resolve(c);
    const body = await c.req.json().catch(() => {
      throw errors.badRequest("JSON 본문이 필요합니다.");
    });
    return c.json(await addRecord(db, a, c.req.param("name"), body, deps.now()), 201);
  });
  r.patch("/collections/:name/:recordId", async (c) => {
    const a = await resolve(c);
    const body = await c.req.json().catch(() => {
      throw errors.badRequest("JSON 본문이 필요합니다.");
    });
    return c.json(
      await updateRecord(db, a, c.req.param("name"), c.req.param("recordId"), body, deps.now()),
    );
  });
  r.delete("/collections/:name/:recordId", async (c) => {
    const a = await resolve(c);
    await deleteRecord(db, a, c.req.param("name"), c.req.param("recordId"), deps.now());
    return c.json({ ok: true as const });
  });
  return r;
}

export function appRoutes(deps: Deps) {
  const { db, config } = deps;
  const r = new Hono<AppEnv>();

  // ── 앱 ──
  r.get("/spaces/:spaceId/apps", async (c) => {
    const { userId } = requireUser(c);
    return c.json({ apps: await listApps(db, c.req.param("spaceId"), userId) });
  });
  r.post("/spaces/:spaceId/apps", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, CreateAppInput);
    return c.json(await createApp(db, c.req.param("spaceId"), userId, input, deps.now()), 201);
  });
  r.get("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getApp(db, c.req.param("appId"), userId));
  });
  r.patch("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateAppInput);
    return c.json(await updateApp(db, c.req.param("appId"), userId, input, deps.now()));
  });
  r.delete("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    await deleteApp(db, c.req.param("appId"), userId, deps.now());
    return c.json({ ok: true as const });
  });

  // ── 편집자 ──
  r.get("/apps/:appId/editors", async (c) => {
    const { userId } = requireUser(c);
    return c.json({ editors: await listEditors(db, c.req.param("appId"), userId) });
  });
  r.put("/apps/:appId/editors/:userId", async (c) => {
    const { userId } = requireUser(c);
    await addEditor(db, c.req.param("appId"), userId, c.req.param("userId"), deps.now());
    return c.json({ ok: true as const });
  });
  r.delete("/apps/:appId/editors/:userId", async (c) => {
    const { userId } = requireUser(c);
    await removeEditor(db, c.req.param("appId"), userId, c.req.param("userId"));
    return c.json({ ok: true as const });
  });

  // ── 링크 설정 ──
  r.get("/apps/:appId/link", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getLinkSettings(db, c.req.param("appId"), userId, config));
  });
  r.put("/apps/:appId/link", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateLinkInput);
    return c.json(
      await updateLinkSettings(db, c.req.param("appId"), userId, input, config, deps.now()),
    );
  });
  r.post("/apps/:appId/link/rotate", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await rotateLink(db, c.req.param("appId"), userId, config, deps.now()));
  });

  // ── 멤버 데이터 ──
  r.route(
    "/apps/:appId/data",
    dataRoutes(deps, async (c) => {
      const { userId } = requireUser(c);
      return resolveMemberAccess(db, c.req.param("appId") ?? "", userId);
    }),
  );

  // ── 링크 참여(비회원) ──
  const readSecret = (c: Context<AppEnv>) => {
    const h = c.req.header(PARTICIPANT_HEADER);
    if (h !== undefined) return h === "new" ? null : h;
    return getCookie(c, PARTICIPANT_COOKIE) ?? null;
  };
  const limit = (key: string, rule: (typeof RATE_RULES)[keyof typeof RATE_RULES]) => {
    if (!deps.rateLimiter.take(key, rule)) throw errors.rateLimited();
  };

  r.get("/l/:token", async (c) => {
    const { link, app } = await findOpenLink(db, c.req.param("token"));
    const p = await findParticipant(db, link, readSecret(c));
    return c.json({
      title: app.title,
      engine: app.engine,
      config: app.config,
      visibility: link.visibility,
      nicknameMode: link.nicknameMode,
      level: ENGINES[app.engine].linkLevels ? link.level : null,
      me: p ? { name: participantName(p), nickname: p.nickname } : null,
    });
  });

  /**
   * 참여: 처음이면 참여자 토큰을 만들고, 이미 참여했으면(유효한 토큰) 닉네임만 바꿉니다.
   * 토큰은 본문으로 돌려주고(앱·WebView 용), 웹을 위해 이 링크 경로에만 쓰이는 쿠키도 심습니다.
   */
  r.post("/l/:token/join", async (c) => {
    const token = c.req.param("token");
    const { link, app } = await findOpenLink(db, token);
    limit(`join:${link.appId}:${clientIp(c, config)}`, RATE_RULES.join);
    const input = await parseJson(c, JoinLinkInput);
    if (link.nicknameMode === "off" && input.nickname) {
      throw errors.badRequest("이 링크는 닉네임을 쓰지 않습니다.");
    }
    const nickname = link.nicknameMode === "off" ? null : (input.nickname ?? null);
    const existing = await findParticipant(db, link, readSecret(c));
    if (linkWriteNeedsNickname(app.engine, link) && !(nickname ?? existing?.nickname)) {
      throw errors.nicknameRequired();
    }

    if (existing) {
      // 토큰 원문은 저장하지 않으므로, 다시 참여하면 새 토큰으로 바꿔 돌려줍니다(이전 토큰은 무효).
      const secret = randomToken();
      await db
        .update(linkParticipants)
        .set({ nickname: nickname ?? existing.nickname, secretHash: hashToken(secret) })
        .where(eq(linkParticipants.id, existing.id));
      setParticipantCookie(c, token, secret);
      return c.json({
        participantToken: secret,
        name: participantName({ nickname: nickname ?? existing.nickname, seq: existing.seq }),
      });
    }

    const secret = randomToken();
    const seq = await db.transaction(async (tx) => {
      // 링크 행을 잠그고 다음 번호를 매깁니다('익명 N').
      await tx
        .select({ id: appLinks.appId })
        .from(appLinks)
        .where(eq(appLinks.appId, link.appId))
        .for("update");
      const [{ next } = { next: 1 }] = await tx
        .select({ next: sql<number>`coalesce(max(${linkParticipants.seq}), 0) + 1` })
        .from(linkParticipants)
        .where(and(eq(linkParticipants.appId, link.appId)));
      await tx.insert(linkParticipants).values({
        appId: link.appId,
        generation: link.generation,
        secretHash: hashToken(secret),
        nickname,
        seq: Number(next),
        createdAt: deps.now(),
      });
      return Number(next);
    });
    setParticipantCookie(c, token, secret);
    return c.json({ participantToken: secret, name: participantName({ nickname, seq }) }, 201);
  });

  function setParticipantCookie(c: Context<AppEnv>, token: string, secret: string) {
    setCookie(c, PARTICIPANT_COOKIE, secret, {
      path: `/v1/l/${token}`,
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "Lax",
      maxAge: 60 * 60 * 24 * 365,
    });
  }

  r.route(
    "/l/:token/data",
    dataRoutes(deps, async (c) => {
      const a = await resolveLinkAccess(db, c.req.param("token") ?? "", readSecret(c));
      if (WRITE.has(c.req.method) && a.principal.kind === "participant") {
        limit(`pw:${a.principal.participantId}`, RATE_RULES.participantWrite);
        limit(`ipw:${a.appId}:${clientIp(c, config)}`, RATE_RULES.ipWrite);
      }
      return a;
    }),
  );

  return r;
}
