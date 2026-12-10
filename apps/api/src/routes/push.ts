import { PushSetting, RegisterPushDeviceInput, UnregisterPushDeviceInput } from "@ourkit/schema";
import type { Context } from "hono";
import { Hono } from "hono";
import { requireUser } from "../auth/middleware";
import type { Db } from "../db/client";
import { parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import { type PushSender, pushTokenCrypto } from "../lib/push";
import { resolveMemberAccess } from "../services/app-access";
import {
  type PushCrypto,
  getMuted,
  registerDevice,
  setMuted,
  unregisterDevice,
} from "../services/push";
import { requireMembership } from "../services/spaces";
import type { AppEnv, Deps } from "../types";

/**
 * 알림은 응답 뒤에 보냅니다. 요청의 DB 연결은 응답과 함께 닫히므로 새로 열어 씁니다.
 * 보내기가 꺼져 있으면(FCM 키 없음) 아무것도 하지 않습니다.
 */
export function pushLater(
  c: Context,
  deps: Deps,
  crypt: PushCrypto,
  work: (db: Db, sender: PushSender, crypt: PushCrypto) => Promise<void>,
) {
  const sender = deps.push;
  if (!sender) return;
  inBackground(
    c,
    (async () => {
      const session = deps.database.open();
      try {
        await work(session.db, sender, crypt);
      } catch (e) {
        console.warn("[push] 알림 작업 실패", e instanceof Error ? e.message : e);
      } finally {
        await session.close();
      }
    })(),
  );
}

export const pushCryptoFor = (deps: Deps) => pushTokenCrypto(deps.config.runTicketSecret);

export function pushRoutes(deps: Deps, crypt: PushCrypto) {
  const r = new Hono<AppEnv>();

  // 기기 등록: 앱이 알림 권한을 받은 뒤, 그리고 켜질 때마다(토큰이 바뀔 수 있음)
  r.post("/push/devices", async (c) => {
    const { userId, sessionId } = requireUser(c);
    const input = await parseJson(c, RegisterPushDeviceInput);
    await registerDevice(c.var.db, { userId, sessionId }, input, crypt, deps.now());
    console.log(`[push] 기기 등록(${input.platform})`);
    return c.json({ ok: true as const });
  });

  r.delete("/push/devices", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UnregisterPushDeviceInput);
    await unregisterDevice(c.var.db, userId, input.token);
    return c.json({ ok: true as const });
  });

  // 공간 알림 끄기: 그 공간 멤버만(아니면 404)
  r.get("/spaces/:spaceId/push", async (c) => {
    const { userId } = requireUser(c);
    const { space } = await requireMembership(c.var.db, c.req.param("spaceId"), userId);
    return c.json({ muted: await getMuted(c.var.db, userId, "space", space.id) });
  });
  r.put("/spaces/:spaceId/push", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, PushSetting);
    const { space } = await requireMembership(c.var.db, c.req.param("spaceId"), userId);
    await setMuted(c.var.db, userId, "space", space.id, input.muted, deps.now());
    return c.json({ muted: input.muted });
  });

  // 앱 알림 끄기: 그 앱을 볼 수 있는 공간 멤버만(아니면 404)
  r.get("/apps/:appId/push", async (c) => {
    const { userId } = requireUser(c);
    const a = await resolveMemberAccess(c.var.db, c.req.param("appId"), userId, deps.now());
    return c.json({ muted: await getMuted(c.var.db, userId, "app", a.appId) });
  });
  r.put("/apps/:appId/push", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, PushSetting);
    const a = await resolveMemberAccess(c.var.db, c.req.param("appId"), userId, deps.now());
    await setMuted(c.var.db, userId, "app", a.appId, input.muted, deps.now());
    return c.json({ muted: input.muted });
  });

  return r;
}
