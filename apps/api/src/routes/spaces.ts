import { CreateSpaceInput, UpdateSpaceInput, UpdateSpacePageInput, webUrls } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "../auth/middleware";
import { apps } from "../db/schema";
import { iso, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import { removeSpacePhotos } from "../services/photos";
import { type PushCrypto, notifyNewMember } from "../services/push";
import { getSpacePage, updateSpacePage } from "../services/space-page";
import {
  acceptInvite,
  createInvite,
  createSpace,
  getSpace,
  leaveSpace,
  listMembers,
  listSpaces,
  previewInvite,
  revokeInvite,
  updateSpace,
} from "../services/spaces";
import type { AppEnv, Deps } from "../types";
import { pushLater } from "./push";

export function spaceRoutes(deps: Deps, pushCrypto: PushCrypto) {
  const { config } = deps;
  const r = new Hono<AppEnv>();

  r.get("/spaces", async (c) => {
    const { userId } = requireUser(c);
    return c.json({ spaces: await listSpaces(c.var.db, userId) });
  });

  r.post("/spaces", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, CreateSpaceInput);
    return c.json(await createSpace(c.var.db, userId, input, deps.now()), 201);
  });

  r.get("/spaces/:spaceId", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getSpace(c.var.db, c.req.param("spaceId"), userId));
  });

  r.patch("/spaces/:spaceId", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateSpaceInput);
    return c.json(await updateSpace(c.var.db, c.req.param("spaceId"), userId, input));
  });

  // 공개 공간 대표 페이지(/p/…) 켜기·끄기
  r.get("/spaces/:spaceId/page", async (c) => {
    const { userId } = requireUser(c);
    return c.json(await getSpacePage(c.var.db, c.req.param("spaceId"), userId, config));
  });
  r.put("/spaces/:spaceId/page", async (c) => {
    const { userId } = requireUser(c);
    const input = await parseJson(c, UpdateSpacePageInput);
    return c.json(await updateSpacePage(c.var.db, c.req.param("spaceId"), userId, input, config));
  });

  r.get("/spaces/:spaceId/members", async (c) => {
    const { userId } = requireUser(c);
    return c.json({ members: await listMembers(c.var.db, c.req.param("spaceId"), userId) });
  });

  r.post("/spaces/:spaceId/leave", async (c) => {
    const { userId } = requireUser(c);
    const spaceId = c.req.param("spaceId");
    const out = await leaveSpace(c.var.db, spaceId, userId, deps.now());
    // 아무도 남지 않아 공간이 지워지면, 그 공간의 사진도 저장소에서 지웁니다(설계 11장).
    if (out.spaceDeleted) await removeSpacePhotos(c.var.db, deps.photos, spaceId, deps.now());
    // 나간 사람이 이 공간 앱에 붙어 있던 실시간 연결을 끊습니다(공간이 지워졌으면 모두).
    const ids = await c.var.db.select({ id: apps.id }).from(apps).where(eq(apps.spaceId, spaceId));
    inBackground(
      c,
      Promise.all(
        ids.map(({ id }) =>
          deps.live.disconnect(id, out.spaceDeleted ? undefined : { kind: "member", who: userId }),
        ),
      ).then(() => {}),
    );
    return c.json(out);
  });

  r.post("/spaces/:spaceId/invites", async (c) => {
    const { userId } = requireUser(c);
    const inv = await createInvite(c.var.db, c.req.param("spaceId"), userId, deps.now());
    return c.json(
      {
        id: inv.id,
        token: inv.token,
        url: webUrls.invite(config.webOrigin, inv.token),
        expiresAt: iso(inv.expiresAt),
      },
      201,
    );
  });

  r.delete("/spaces/:spaceId/invites/:inviteId", async (c) => {
    const { userId } = requireUser(c);
    await revokeInvite(
      c.var.db,
      c.req.param("spaceId"),
      c.req.param("inviteId"),
      userId,
      deps.now(),
    );
    return c.json({ ok: true as const });
  });

  // 초대 미리보기는 로그인 전에도 볼 수 있습니다(초대 랜딩 화면, OG 미리보기).
  r.get("/invites/:token", async (c) => {
    return c.json(await previewInvite(c.var.db, c.req.param("token"), deps.now()));
  });

  r.post("/invites/:token/accept", async (c) => {
    const { userId } = requireUser(c);
    const out = await acceptInvite(c.var.db, c.req.param("token"), userId, deps.now());
    // 처음 들어온 사람이면 기존 멤버에게 알림(내용: 이름과 공간 이름뿐)
    if (!out.alreadyMember) {
      pushLater(c, deps, pushCrypto, (db, sender, crypt) =>
        notifyNewMember(db, sender, crypt, out.spaceId, userId, deps.now()),
      );
    }
    return c.json(out);
  });

  return r;
}
