import {
  AdminRejectInput,
  AdminStoreFilter,
  type AdminStoreList,
  type MyStoreItemList,
  ReportInput,
  type StoreCandidateList,
  type StoreResultList,
  StoreSubmitInput,
  type StoreSubmitResult,
} from "@ourkit/schema";
import { type Context, Hono } from "hono";
import { requireUser } from "../auth/middleware";
import { errors, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import type { RateRuleName } from "../lib/rate-limit";
import {
  adminApprove,
  adminDetail,
  adminHide,
  adminList,
  adminReject,
  adminRemove,
  adminRestore,
  isAdmin,
  itemVersion,
  listCandidates,
  listMyItems,
  listResultsUnseen,
  liveThumbKey,
  markResultSeen,
  removeMyItem,
  reportItem,
  setThumb,
  storeReportAlertText,
  submitAlertText,
  submitToStore,
  thumbKeyOf,
} from "../services/store";
import type { AppEnv, Deps } from "../types";

/**
 * 스토어 2단계(docs/store-stage2-design.md 4·5장).
 * - 만든 사람: 신청(앱 메뉴·스토어 '내 앱 올리기'), 내 목록·내리기, 검수 결과 알림
 * - 누구나: 신고, 썸네일
 * - 운영자(ADMIN_USER_IDS): 검수함. 운영자가 아니면 있는 줄 모르게 404
 */
export function storeRoutes(deps: Deps) {
  const r = new Hono<AppEnv>();
  const limit = async (key: string, rule: RateRuleName) => {
    if (!(await deps.rateLimiter.take(key, rule))) throw errors.rateLimited();
  };
  const alert = (c: Context<AppEnv>, text: string) => {
    if (deps.opsAlert) inBackground(c, deps.opsAlert.send(text));
  };
  const photos = deps.photos;
  const dropThumb = (c: Context<AppEnv>, key: string | null) => {
    if (key && photos) inBackground(c, photos.delete(key));
  };

  /**
   * 첫 화면을 찍어 붙입니다(응답 뒤에). 요청의 DB 연결은 응답과 함께 닫히므로 따로 엽니다.
   * 찍는 동안 새 버전이 승인되면 setThumb 이 버전을 보고 붙이지 않습니다.
   */
  const shoot = (c: Context<AppEnv>, id: string, version: number, oldKey: string | null) => {
    const shooter = deps.shooter;
    if (!shooter || !photos) return;
    inBackground(
      c,
      (async () => {
        const bytes = await shooter.shoot(`${deps.config.webOrigin}/shot/u-${id}`);
        if (!bytes) return;
        const key = thumbKeyOf(id, version);
        await photos.put(key, { bytes, type: "image/jpeg" });
        const session = deps.database.open();
        try {
          if (await setThumb(session.db, id, version, key)) {
            if (oldKey && oldKey !== key) await photos.delete(oldKey);
          } else {
            await photos.delete(key);
          }
        } finally {
          await session.close();
        }
      })(),
    );
  };

  // ── 만든 사람 ──

  r.post("/apps/:id/store", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, StoreSubmitInput);
    const out = await submitToStore(c.var.db, c.req.param("id"), userId, input, deps.now());
    console.log(`[store] 신청(${out.isNew ? "새 앱" : "새 버전"})`);
    alert(c, submitAlertText(out, input));
    return c.json<StoreSubmitResult>({ id: out.id, status: out.status }, out.isNew ? 201 : 200);
  });

  r.get("/me/store-candidates", async (c) => {
    const { userId } = requireUser(c);
    return c.json<StoreCandidateList>(await listCandidates(c.var.db, userId));
  });

  r.get("/me/store", async (c) => {
    const { userId } = requireUser(c);
    return c.json<MyStoreItemList>({ items: await listMyItems(c.var.db, userId) });
  });

  r.delete("/me/store/:id", async (c) => {
    const { userId } = requireUser(c);
    const out = await removeMyItem(c.var.db, userId, c.req.param("id"), deps.now());
    dropThumb(c, out.thumbKey);
    return c.json({ ok: true as const });
  });

  r.get("/me/store/results", async (c) => {
    const { userId } = requireUser(c);
    return c.json<StoreResultList>({ items: await listResultsUnseen(c.var.db, userId) });
  });

  r.post("/me/store/results/:id/seen", async (c) => {
    const { userId } = requireUser(c);
    await markResultSeen(c.var.db, userId, c.req.param("id"), deps.now());
    return c.json({ ok: true as const });
  });

  // ── 누구나 ──

  r.post("/store/:id/report", async (c) => {
    const id = c.req.param("id");
    const input = await parseJson(c, ReportInput);
    await limit(`store-report:${id}:${deps.clientIp(c)}`, "report");
    const out = await reportItem(c.var.db, id, c.var.auth?.userId ?? null, input, deps.now());
    console.log(`[store] 신고(${input.reason})${out.hiddenNow ? " → 숨김" : ""}`);
    if (out.recorded) alert(c, storeReportAlertText(id, input, out));
    return c.json({ ok: true as const });
  });

  /** 썸네일. 주소에 버전이 있어(?v=) 오래 캐시해도 새 버전이 바로 보입니다. */
  r.get("/store/:id/thumb", async (c) => {
    const key = await liveThumbKey(c.var.db, c.req.param("id"));
    const photo = key && photos ? await photos.get(key) : null;
    if (!photo) throw errors.notFound();
    return c.body(photo.bytes, 200, {
      "content-type": photo.type,
      "x-content-type-options": "nosniff",
      "cache-control": "public, max-age=604800",
    });
  });

  // ── 운영자 ──

  const requireAdmin = (c: Context<AppEnv>) => {
    const auth = c.var.auth;
    if (!auth || !isAdmin(deps.config.adminUserIds, auth.userId)) throw errors.notFound();
    return auth;
  };

  /** 웹이 검수함 입구를 보일지 정합니다. 운영자가 아니면 404 */
  r.get("/admin/me", (c) => {
    requireAdmin(c);
    return c.json({ ok: true as const });
  });

  r.get("/admin/store", async (c) => {
    requireAdmin(c);
    const f = AdminStoreFilter.safeParse(c.req.query("filter") ?? "review");
    if (!f.success) throw errors.badRequest("알 수 없는 목록이에요.");
    c.header("cache-control", "no-store");
    return c.json<AdminStoreList>({ items: await adminList(c.var.db, f.data) });
  });

  r.get("/admin/store/:id", async (c) => {
    requireAdmin(c);
    c.header("cache-control", "no-store");
    return c.json(await adminDetail(c.var.db, c.req.param("id")));
  });

  r.post("/admin/store/:id/approve", async (c) => {
    requireAdmin(c);
    const id = c.req.param("id");
    const out = await adminApprove(c.var.db, id, deps.now());
    console.log(`[store] 승인 v${out.version}`);
    shoot(c, id, out.version, out.oldThumbKey);
    return c.json({ ok: true as const });
  });

  r.post("/admin/store/:id/reject", async (c) => {
    requireAdmin(c);
    const { reason } = await parseJson(c, AdminRejectInput);
    await adminReject(c.var.db, c.req.param("id"), reason, deps.now());
    console.log("[store] 반려");
    return c.json({ ok: true as const });
  });

  r.post("/admin/store/:id/hide", async (c) => {
    requireAdmin(c);
    await adminHide(c.var.db, c.req.param("id"), deps.now());
    return c.json({ ok: true as const });
  });

  r.post("/admin/store/:id/restore", async (c) => {
    requireAdmin(c);
    await adminRestore(c.var.db, c.req.param("id"), deps.now());
    return c.json({ ok: true as const });
  });

  r.post("/admin/store/:id/remove", async (c) => {
    requireAdmin(c);
    const { reason } = await parseJson(c, AdminRejectInput);
    const out = await adminRemove(c.var.db, c.req.param("id"), reason, deps.now());
    dropThumb(c, out.thumbKey);
    return c.json({ ok: true as const });
  });

  /** 썸네일 다시 찍기(실패했거나 한도에 걸렸을 때) */
  r.post("/admin/store/:id/thumb", async (c) => {
    requireAdmin(c);
    const id = c.req.param("id");
    if (!deps.shooter) throw errors.badRequest("이 서버에서는 첫 화면을 찍을 수 없어요.");
    const v = await itemVersion(c.var.db, id);
    shoot(c, id, v.version, v.oldThumbKey);
    return c.json({ ok: true as const });
  });

  return r;
}
