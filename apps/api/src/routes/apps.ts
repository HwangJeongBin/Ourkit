import {
  CreateAppInput,
  DealInput,
  ENGINES,
  JoinLinkInput,
  KvScope,
  PARTICIPANT_COOKIE,
  PHOTO_MAX_BYTES,
  PickInput,
  PutKvInput,
  PutLocalInput,
  ReportInput,
  RestoreHtmlInput,
  SecretCheckInput,
  SetSurpriseInput,
  SubmitScoreInput,
  UpdateAppInput,
  UpdateLinkInput,
  UploadHtmlInput,
  linkWriteNeedsNickname,
} from "@ourkit/schema";
import { and, eq, sql } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { setCookie } from "hono/cookie";
import { readParticipantSecret, requireUser } from "../auth/middleware";
import { appLinks, linkParticipants } from "../db/schema";
import { errors, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import type { RateRuleName } from "../lib/rate-limit";
import { hashToken, randomToken } from "../lib/tokens";
import {
  type AppAccess,
  blockSurpriseHero,
  findOpenLink,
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
  setSurprise,
  updateApp,
  updateLinkSettings,
} from "../services/apps";
import { drawDeal, drawManitto, drawPick, resetDraw } from "../services/draws";
import {
  getHtmlSource,
  issueLinkRunTicket,
  issueRunTicket,
  listHtmlVersions,
  readRunTicket,
  restoreHtmlVersion,
  uploadHtml,
} from "../services/html";
import {
  getPhoto,
  listPhotos,
  removeAppPhotos,
  removePhoto,
  uploadPhoto,
} from "../services/photos";
import { type AppActivity, type PushCrypto, notifyAppActivity } from "../services/push";
import {
  addRecord,
  deleteRecord,
  getKv,
  getLocal,
  listDataMembers,
  listRecords,
  putKv,
  putLocal,
  submitScore,
  topScores,
  updateRecord,
} from "../services/records";
import { recordReport, reportAlertText, reporterOf } from "../services/reports";
import { checkSecret, openLocked, principalKey } from "../services/secrets";
import type { AppEnv, Deps } from "../types";
import { pushLater } from "./push";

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
function dataRoutes(
  deps: Deps,
  pushCrypto: PushCrypto,
  resolve: (c: Context<AppEnv>) => Promise<AppAccess>,
) {
  const r = new Hono<AppEnv>();
  /** 쓰기가 끝난 뒤 같은 앱을 연 화면에 "바뀜"을 알립니다(실시간 ⑫). 응답은 기다리지 않습니다. */
  const changed = (c: Context, a: AppAccess, target: "records" | "kv", name: string) =>
    inBackground(
      c,
      deps.live.publish({ appId: a.appId, spaceId: a.spaceId, target, name, at: deps.now() }),
    );
  /** 공간 멤버에게 휴대폰 알림(링크 참여자가 해도 받는 사람은 멤버뿐, 내용은 넣지 않음). 응답 뒤에 보냅니다. */
  const notify = (c: Context, a: AppAccess, kind: AppActivity) =>
    pushLater(c, deps, pushCrypto, (db, sender, crypt) =>
      notifyAppActivity(db, sender, crypt, a, kind, deps.now()),
    );

  // ── HTML 앱 비밀(2-4) ──
  r.post("/secrets/:key/check", async (c) => {
    const a = await resolve(c);
    const key = c.req.param("key");
    const { answer } = await parseJson(c, SecretCheckInput);
    if (!(await deps.rateLimiter.take(`${a.appId}:${principalKey(a)}:${key}`, "secretTry"))) {
      throw errors.rateLimited();
    }
    return c.json(await checkSecret(c.var.db, a, key, answer, deps.now()));
  });
  // ── 뽑기·마니또(2-5) ──
  r.post("/draws/:key/manitto", async (c) => {
    const a = await resolve(c);
    return c.json(await drawManitto(c.var.db, a, c.req.param("key"), deps.now()));
  });
  r.post("/draws/:key/pick", async (c) => {
    const a = await resolve(c);
    const input = await parseJson(c, PickInput);
    return c.json(await drawPick(c.var.db, a, c.req.param("key"), input, deps.now()));
  });
  r.post("/draws/:key/deal", async (c) => {
    const a = await resolve(c);
    const input = await parseJson(c, DealInput);
    return c.json(await drawDeal(c.var.db, a, c.req.param("key"), input, deps.now()));
  });
  r.delete("/draws/:key", async (c) => {
    const a = await resolve(c);
    return c.json(await resetDraw(c.var.db, a, c.req.param("key")));
  });
  // ── 사진(⑤, 설계 11장): 공간 멤버만. 본문은 이미지 바이트 그대로 ──
  r.get("/photos", async (c) => {
    const a = await resolve(c);
    return c.json(await listPhotos(c.var.db, a));
  });
  r.post("/photos", async (c) => {
    const a = await resolve(c);
    if (Number(c.req.header("content-length") ?? 0) > PHOTO_MAX_BYTES) {
      throw errors.tooLarge("사진은 1MB까지 올릴 수 있어요.");
    }
    if (a.principal.kind === "member" && a.engine === "html") {
      if (!(await deps.rateLimiter.take(a.principal.userId, "photoUpload"))) {
        throw errors.rateLimited();
      }
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const out = await uploadPhoto(c.var.db, deps.photos, a, bytes, deps.now());
    changed(c, a, "records", "_photos");
    return c.json(out, 201);
  });
  r.get("/photos/:photoId", async (c) => {
    const a = await resolve(c);
    const p = await getPhoto(c.var.db, deps.photos, a, c.req.param("photoId"));
    return c.body(p.bytes, 200, {
      "content-type": p.type,
      "x-content-type-options": "nosniff",
      "content-disposition": "inline",
      // 사진은 id 마다 바뀌지 않습니다. 본 사람의 브라우저에만 하루 둡니다.
      "cache-control": "private, max-age=86400",
    });
  });
  r.delete("/photos/:photoId", async (c) => {
    const a = await resolve(c);
    const out = await removePhoto(c.var.db, deps.photos, a, c.req.param("photoId"), deps.now());
    changed(c, a, "records", "_photos");
    return c.json(out);
  });

  r.get("/locked/:key", async (c) => {
    const a = await resolve(c);
    return c.json(await openLocked(c.var.db, a, c.req.param("key"), deps.now()));
  });

  r.get("/kv/:scope/:key", async (c) => {
    const a = await resolve(c);
    return c.json(await getKv(c.var.db, a, parseScope(c.req.param("scope")), c.req.param("key")));
  });
  r.put("/kv/:scope/:key", async (c) => {
    const a = await resolve(c);
    const { value } = await parseJson(c, PutKvInput);
    const key = c.req.param("key");
    const scope = parseScope(c.req.param("scope"));
    const out = await putKv(c.var.db, a, scope, key, value, deps.now());
    changed(c, a, "kv", key);
    // 함께 쓰는 칸(shared)만 알림. 나만 보는 칸(me)은 다른 사람이 볼 것이 없음
    if (scope === "shared") notify(c, a, "updated");
    return c.json(out);
  });

  r.get("/collections/:name", async (c) => {
    const a = await resolve(c);
    return c.json(
      await listRecords(c.var.db, a, c.req.param("name"), {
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
    const name = c.req.param("name");
    const out = await addRecord(c.var.db, a, name, body, deps.now());
    changed(c, a, "records", name);
    notify(c, a, "added");
    return c.json(out, 201);
  });
  r.patch("/collections/:name/:recordId", async (c) => {
    const a = await resolve(c);
    const body = await c.req.json().catch(() => {
      throw errors.badRequest("JSON 본문이 필요합니다.");
    });
    const name = c.req.param("name");
    const out = await updateRecord(c.var.db, a, name, c.req.param("recordId"), body, deps.now());
    changed(c, a, "records", name);
    notify(c, a, "updated");
    return c.json(out);
  });
  r.delete("/collections/:name/:recordId", async (c) => {
    const a = await resolve(c);
    const name = c.req.param("name");
    await deleteRecord(c.var.db, a, name, c.req.param("recordId"), deps.now());
    changed(c, a, "records", name);
    return c.json({ ok: true as const });
  });

  // ── HTML 앱 연결 다리(2-3). HTML 앱이 아니면 404 ──
  r.get("/local", async (c) => {
    const a = await resolve(c);
    return c.json({ items: await getLocal(c.var.db, a) });
  });
  r.put("/local", async (c) => {
    const a = await resolve(c);
    const { items } = await parseJson(c, PutLocalInput);
    return c.json(await putLocal(c.var.db, a, items, deps.now()));
  });
  r.get("/members", async (c) => {
    const a = await resolve(c);
    return c.json(await listDataMembers(c.var.db, a));
  });
  r.get("/scores/:name", async (c) => {
    const a = await resolve(c);
    const order = c.req.query("order");
    if (order !== undefined && order !== "asc" && order !== "desc") {
      throw errors.badRequest("order 는 asc 또는 desc 입니다.");
    }
    return c.json(
      await topScores(c.var.db, a, c.req.param("name"), {
        n: parseLimit(c.req.query("n")),
        lowerIsBetter: order === undefined ? undefined : order === "asc",
      }),
    );
  });
  r.post("/scores/:name", async (c) => {
    const a = await resolve(c);
    const input = await parseJson(c, SubmitScoreInput);
    const name = c.req.param("name");
    const out = await submitScore(c.var.db, a, name, input, deps.now());
    changed(c, a, "records", `_scores:${name}`);
    notify(c, a, "added");
    return c.json(out);
  });
  return r;
}

export function appRoutes(deps: Deps, pushCrypto: PushCrypto) {
  const { config } = deps;
  const r = new Hono<AppEnv>();

  // ── 앱 ──
  r.get("/spaces/:spaceId/apps", async (c) => {
    const { userId } = requireUser(c);
    return c.json({
      apps: await listApps(c.var.db, c.req.param("spaceId"), userId, config, deps.now()),
    });
  });
  r.post("/spaces/:spaceId/apps", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, CreateAppInput);
    return c.json(
      await createApp(c.var.db, c.req.param("spaceId"), userId, input, deps.now()),
      201,
    );
  });
  r.get("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getApp(c.var.db, c.req.param("appId"), userId, deps.now()));
  });
  r.patch("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateAppInput);
    return c.json(await updateApp(c.var.db, c.req.param("appId"), userId, input, deps.now()));
  });
  // ── 깜짝 숨김(2-5): 주인공은 공개 시각 전까지 이 앱을 열 수 없음 ──
  r.put("/apps/:appId/surprise", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, SetSurpriseInput);
    const out = await setSurprise(c.var.db, c.req.param("appId"), userId, input, deps.now());
    // 주인공이 이미 연결해 있었다면 끊습니다(다시 붙으면 404).
    inBackground(c, deps.live.disconnect(out.id, { who: input.userId }));
    return c.json(out);
  });
  r.delete("/apps/:appId/surprise", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await setSurprise(c.var.db, c.req.param("appId"), userId, null, deps.now()));
  });
  r.delete("/apps/:appId", async (c) => {
    const { userId } = requireUser(c);
    const gone = await deleteApp(c.var.db, c.req.param("appId"), userId, deps.now());
    // 지운 앱의 사진은 저장소에서도 바로 지웁니다(설계 11장).
    await removeAppPhotos(c.var.db, deps.photos, gone, deps.now());
    inBackground(c, deps.live.disconnect(gone.appId));
    return c.json({ ok: true as const });
  });

  // ── HTML 앱(만든 사람·편집자) ──
  r.get("/apps/:appId/html", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getHtmlSource(c.var.db, c.req.param("appId"), userId, deps.now()));
  });
  r.put("/apps/:appId/html", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UploadHtmlInput);
    const res = await uploadHtml(c.var.db, c.req.param("appId"), userId, input, deps.now());
    const app = await getApp(c.var.db, res.app.id, userId, deps.now());
    return c.json({ ...res, app });
  });
  r.get("/apps/:appId/html/versions", async (c) => {
    const { userId } = requireUser(c);
    return c.json({
      versions: await listHtmlVersions(c.var.db, c.req.param("appId"), userId, deps.now()),
    });
  });
  r.post("/apps/:appId/html/versions/:versionId/restore", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, RestoreHtmlInput);
    const appId = c.req.param("appId");
    await restoreHtmlVersion(c.var.db, appId, userId, c.req.param("versionId"), input, deps.now());
    return c.json(await getApp(c.var.db, appId, userId, deps.now()));
  });

  // ── HTML 앱 실행(2-2) ──
  // 부모 화면이 실행 표를 받고, iframe 은 웹 서버의 /run/h/{ticket} 을 엽니다.
  r.post("/apps/:appId/run", async (c) => {
    const { userId } = requireUser(c);
    return c.json(
      await issueRunTicket(
        c.var.db,
        c.req.param("appId"),
        userId,
        config.runTicketSecret,
        deps.now(),
      ),
    );
  });
  // 웹 서버(/run/h)가 부르는 경로. 로그인 대신 실행 표로 확인합니다.
  r.get("/run/:ticket", async (c) => {
    c.header("cache-control", "private, no-store");
    return c.json(
      await readRunTicket(c.var.db, c.req.param("ticket"), config.runTicketSecret, deps.now()),
    );
  });

  // ── 편집자 ──
  r.get("/apps/:appId/editors", async (c) => {
    const { userId } = requireUser(c);
    return c.json({
      editors: await listEditors(c.var.db, c.req.param("appId"), userId, deps.now()),
    });
  });
  r.put("/apps/:appId/editors/:userId", async (c) => {
    const { userId } = requireUser(c);
    await addEditor(c.var.db, c.req.param("appId"), userId, c.req.param("userId"), deps.now());
    return c.json({ ok: true as const });
  });
  r.delete("/apps/:appId/editors/:userId", async (c) => {
    const { userId } = requireUser(c);
    await removeEditor(c.var.db, c.req.param("appId"), userId, c.req.param("userId"), deps.now());
    return c.json({ ok: true as const });
  });

  // ── 링크 설정 ──
  r.get("/apps/:appId/link", async (c) => {
    const { userId } = requireUser(c);
    return c.json(
      await getLinkSettings(c.var.db, c.req.param("appId"), userId, config, deps.now()),
    );
  });
  r.put("/apps/:appId/link", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateLinkInput);
    const out = await updateLinkSettings(
      c.var.db,
      c.req.param("appId"),
      userId,
      input,
      config,
      deps.now(),
    );
    // 링크를 끄거나 공개 범위를 바꾸면 링크 참여자는 다시 붙으며 권한을 다시 확인합니다.
    inBackground(c, deps.live.disconnect(c.req.param("appId").toLowerCase(), { kind: "link" }));
    return c.json(out);
  });
  r.post("/apps/:appId/link/rotate", async (c) => {
    const { userId } = requireUser(c);
    const out = await rotateLink(c.var.db, c.req.param("appId"), userId, config, deps.now());
    inBackground(c, deps.live.disconnect(c.req.param("appId").toLowerCase(), { kind: "link" }));
    return c.json(out);
  });

  // ── 멤버 데이터 ──
  r.route(
    "/apps/:appId/data",
    dataRoutes(deps, pushCrypto, async (c) => {
      const { userId } = requireUser(c);
      return resolveMemberAccess(c.var.db, c.req.param("appId") ?? "", userId, deps.now());
    }),
  );

  // ── 링크 참여(비회원) ──
  const readSecret = (c: Context<AppEnv>) => readParticipantSecret(deps, c);
  const limit = async (key: string, rule: RateRuleName) => {
    if (!(await deps.rateLimiter.take(key, rule))) throw errors.rateLimited();
  };

  r.get("/l/:token", async (c) => {
    const {
      link,
      app,
      participant: p,
    } = await findOpenLink(c.var.db, c.req.param("token"), readSecret(c));
    blockSurpriseHero(app, c.var.auth?.userId, deps.now());
    return c.json({
      title: app.title,
      engine: app.engine,
      templateId: app.templateId,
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
    const { link, app, participant: existing } = await findOpenLink(c.var.db, token, readSecret(c));
    blockSurpriseHero(app, c.var.auth?.userId, deps.now());
    await limit(`join:${link.appId}:${deps.clientIp(c)}`, "join");
    const input = await parseJson(c, JoinLinkInput);
    if (link.nicknameMode === "off" && input.nickname) {
      throw errors.badRequest("이 링크는 닉네임을 쓰지 않습니다.");
    }
    const nickname = link.nicknameMode === "off" ? null : (input.nickname ?? null);
    if (linkWriteNeedsNickname(app.engine, link) && !(nickname ?? existing?.nickname)) {
      throw errors.nicknameRequired();
    }

    if (existing) {
      // 토큰 원문은 저장하지 않으므로, 다시 참여하면 새 토큰으로 바꿔 돌려줍니다(이전 토큰은 무효).
      const secret = randomToken();
      await c.var.db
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
    const seq = await c.var.db.transaction(async (tx) => {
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

  // 공개 링크 신고(Apple 1.2): 참여하지 않았거나 로그인하지 않아도 됩니다.
  r.post("/l/:token/report", async (c) => {
    const { link, app, participant } = await findOpenLink(
      c.var.db,
      c.req.param("token"),
      readSecret(c),
    );
    await limit(`report:${link.appId}:${deps.clientIp(c)}`, "report");
    const input = await parseJson(c, ReportInput);
    const reporter = reporterOf(participant, c.var.auth?.userId ?? null);
    const out = await recordReport(c.var.db, link, reporter, input, deps.now());
    if (out.blockedNow) inBackground(c, deps.live.disconnect(link.appId, { kind: "link" }));
    if (out.recorded && deps.opsAlert) {
      inBackground(c, deps.opsAlert.send(reportAlertText(app, input, out)));
    }
    return c.json({ ok: true as const });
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

  // 기본 템플릿 HTML 앱의 실행 표(참여자만). iframe 은 멤버와 같은 /run/h/{ticket} 을 엽니다.
  r.post("/l/:token/run", async (c) => {
    const t = await issueLinkRunTicket(
      c.var.db,
      c.req.param("token"),
      readSecret(c),
      c.var.auth?.userId,
      config.runTicketSecret,
      deps.now(),
    );
    return c.json(t);
  });

  r.route(
    "/l/:token/data",
    dataRoutes(deps, pushCrypto, async (c) => {
      const a = await resolveLinkAccess(c.var.db, c.req.param("token") ?? "", readSecret(c));
      blockSurpriseHero(a.app, c.var.auth?.userId, deps.now());
      if (WRITE.has(c.req.method) && a.principal.kind === "participant") {
        await limit(`pw:${a.principal.participantId}`, "participantWrite");
        await limit(`ipw:${a.appId}:${deps.clientIp(c)}`, "ipWrite");
      }
      return a;
    }),
  );

  return r;
}
