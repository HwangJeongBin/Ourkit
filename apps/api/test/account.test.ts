import { DELETED_USER_NAME } from "@ourkit/schema";
import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { appKv, authIdentities, sessions, users } from "../src/db/schema";
import type { LiveTarget } from "../src/lib/live";
import { noLiveHub } from "../src/lib/live";
import { createMemoryPhotoStore } from "../src/lib/photo-store";
import { addMember, newApp, newSpace } from "./app-helpers";
import {
  type Agent,
  type AuthMode,
  type TestApp,
  WEB,
  call,
  createTestApp,
  db,
  login,
} from "./helpers";

/**
 * 회원 탈퇴(4-1, 결정 2026-12-07: 기록은 남기고 이름만 지움).
 * 함께 쓰던 공간의 기록은 남고 작성자는 '탈퇴한 사용자', 나만 보는 값은 지우고,
 * 혼자 있던 공간은 사진까지 지우며, 로그인 수단·세션이 사라져 다시 로그인하면 새 계정.
 */
const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0xff, 0xd9,
]);
const col = (appId: string, name: string) => `/v1/apps/${appId}/data/collections/${name}`;

async function upload(t: TestApp, who: Agent, appId: string) {
  const res = await t.app.request(`/v1/apps/${appId}/data/photos`, {
    method: "POST",
    headers: { ...who.headers, "content-type": "image/jpeg" },
    body: JPEG,
  });
  expect(res.status).toBe(201);
}

async function htmlApp(t: TestApp, who: Agent, spaceId: string) {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "추억",
    html: "<p>추억</p>",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

describe.each(["cookie", "bearer"] as AuthMode[])("회원 탈퇴 (%s)", (mode) => {
  function setup() {
    const store = createMemoryPhotoStore();
    const cuts: [string, LiveTarget | undefined][] = [];
    const t = createTestApp({
      deps: {
        photos: store,
        live: { ...noLiveHub, disconnect: (appId, target) => void cuts.push([appId, target]) },
      },
    });
    return { t, store, cuts };
  }

  it("confirm 없이는 거부, 로그인 안 하면 401", async () => {
    const { t } = setup();
    const me = await login(t, "민지", mode);
    expect((await call(t, me, "DELETE", "/v1/me", {})).status).toBe(400);
    expect((await call(t, me, "DELETE", "/v1/me", { confirm: false })).status).toBe(400);
    expect((await call(t, me, "GET", "/v1/me")).status).toBe(200);
    expect(
      (await call(t, null, "DELETE", "/v1/me", { confirm: true }, { origin: WEB })).status,
    ).toBe(401);
  });

  it("탈퇴하면 모든 경로 401, 로그인 수단·세션이 지워지고 다시 로그인하면 새 계정", async () => {
    const { t } = setup();
    const me = await login(t, "민지", mode);
    const spaces = await call(t, me, "GET", "/v1/spaces");
    const personal = spaces.body.spaces[0].id as string;

    const r = await call(t, me, "DELETE", "/v1/me", { confirm: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toEqual({ ok: true });
    if (mode === "cookie") {
      expect(r.res.headers.getSetCookie().join(";")).toMatch(/ok_session=;/);
    }

    for (const [m, p] of [
      ["GET", "/v1/me"],
      ["GET", "/v1/spaces"],
      ["GET", `/v1/spaces/${personal}`],
      ["POST", "/v1/spaces"],
      ["PATCH", "/v1/me"],
      ["DELETE", "/v1/me"],
    ] as const) {
      const body = m === "GET" ? undefined : { name: "x", displayName: "x", confirm: true };
      expect((await call(t, me, m, p, body)).status, `${m} ${p}`).toBe(401);
    }
    expect(
      await db.select().from(authIdentities).where(eq(authIdentities.userId, me.userId)),
    ).toEqual([]);
    expect(await db.select().from(sessions).where(eq(sessions.userId, me.userId))).toEqual([]);
    const [row] = await db.select().from(users).where(eq(users.id, me.userId));
    expect(row).toMatchObject({ displayName: DELETED_USER_NAME, avatarUrl: null });

    const again = await login(t, "민지", mode);
    expect(again.userId).not.toBe(me.userId);
    expect((await call(t, again, "GET", "/v1/spaces")).body.spaces).toHaveLength(1);
  });

  it("함께 쓰던 공간: 기록은 남고 작성자는 '탈퇴한 사용자', 소유권·만든 앱은 다음 멤버에게", async () => {
    const { t, cuts } = setup();
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const spaceId = await newSpace(t, me);
    await addMember(t, me, spaceId, friend);
    const appId = await newApp(t, me, spaceId, "qna");
    await call(t, me, "POST", col(appId, "answers"), { questionId: "q1", text: "내 답" });
    await call(t, me, "PUT", `/v1/apps/${appId}/data/kv/me/memo`, { value: "나만 보는 메모" });
    await call(t, me, "PUT", `/v1/apps/${appId}/data/kv/shared/theme`, { value: "pink" });

    expect((await call(t, me, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);

    const s = await call(t, friend, "GET", `/v1/spaces/${spaceId}`);
    expect(s.body).toMatchObject({ ownerId: friend.userId, myRole: "owner", memberCount: 1 });
    const app = await call(t, friend, "GET", `/v1/apps/${appId}`);
    expect(app.status).toBe(200);
    expect(app.body.creatorId).toBe(friend.userId);

    const list = await call(t, friend, "GET", col(appId, "answers"));
    expect(list.body.records).toHaveLength(1);
    expect(list.body.records[0].data.text).toBe("내 답");
    expect(list.body.records[0].author).toMatchObject({ name: DELETED_USER_NAME, left: true });

    // 나만 보는 값은 지우고, 함께 쓰는 값은 남김
    const kv = await db.select().from(appKv).where(eq(appKv.appId, appId));
    expect(kv.map((k) => [k.ownerKind, k.key])).toEqual([["app", "theme"]]);
    expect(
      await db
        .select()
        .from(appKv)
        .where(and(eq(appKv.ownerKind, "user"), eq(appKv.ownerId, me.userId))),
    ).toEqual([]);

    // 이 사람의 실시간 연결만 끊음
    expect(cuts).toContainEqual([appId, { kind: "member", who: me.userId }]);
  });

  it("혼자 있던 공간(내 공간 포함)은 사진까지 지우고, 남의 공간 사진은 그대로", async () => {
    const { t, store, cuts } = setup();
    const me = await login(t, "민지", mode);
    const other = await login(t, "해린", mode);
    const mine = (await call(t, me, "GET", "/v1/spaces")).body.spaces[0].id as string;
    const solo = await newSpace(t, me, "혼자");
    const theirs = await newSpace(t, other, "남의 공간");
    const a1 = await htmlApp(t, me, mine);
    const a2 = await htmlApp(t, me, solo);
    const a3 = await htmlApp(t, other, theirs);
    await upload(t, me, a1);
    await upload(t, me, a2);
    await upload(t, other, a3);
    expect(store.keys()).toHaveLength(3);

    expect((await call(t, me, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    expect(store.keys()).toHaveLength(1);
    expect(store.keys()[0]).toContain(a3);
    expect(cuts).toContainEqual([a1, undefined]);
    expect(cuts).toContainEqual([a2, undefined]);
    expect(cuts.some(([id]) => id === a3)).toBe(false);
    expect((await call(t, other, "GET", `/v1/spaces/${theirs}`)).status).toBe(200);
  });

  it("다른 사람의 계정·세션에는 영향 없음", async () => {
    const { t } = setup();
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    await call(t, me, "DELETE", "/v1/me", { confirm: true });
    const r = await call(t, friend, "GET", "/v1/me");
    expect(r.status).toBe(200);
    expect(r.body.displayName).toBe("하니");
  });
});
