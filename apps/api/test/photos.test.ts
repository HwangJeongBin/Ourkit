import { PHOTO_MAX_BYTES, PHOTO_SPACE_MAX } from "@ourkit/schema";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { appRecords, apps } from "../src/db/schema";
import {
  type PhotoStore,
  PhotoStoreFullError,
  createMemoryPhotoStore,
} from "../src/lib/photo-store";
import { addMember, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type Agent, type AuthMode, type TestApp, call, createTestApp, db, login } from "./helpers";

/**
 * 사진(⑤, 설계 11장): 공간 멤버만 올리고 보고, 다른 공간·다른 앱·다른 엔진에서는 찾을 수 없음(404).
 * 링크 참여자는 403, 지우기는 올린 사람·앱 만든 사람만, 앱을 지우면 저장소에서도 지움.
 */

const JPEG = new Uint8Array([
  0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0xff, 0xd9,
]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const WEBP = new Uint8Array([
  ...new TextEncoder().encode("RIFF"),
  4,
  0,
  0,
  0,
  ...new TextEncoder().encode("WEBPVP8 "),
]);

const d = (appId: string) => `/v1/apps/${appId}/data`;

async function newHtmlApp(t: TestApp, who: Agent, spaceId: string, title = "추억 타임라인") {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title,
    html: "<p>추억</p><script>ourkit.ready()</script>",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

/** 이미지 바이트를 그대로 올림 */
async function upload(
  t: TestApp,
  headers: Record<string, string>,
  path: string,
  bytes: Uint8Array,
  type = "image/jpeg",
) {
  const res = await t.app.request(path, {
    method: "POST",
    headers: { ...headers, "content-type": type },
    body: bytes,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function download(t: TestApp, headers: Record<string, string>, path: string) {
  const res = await t.app.request(path, { headers });
  return { status: res.status, res, bytes: new Uint8Array(await res.arrayBuffer()) };
}

describe.each(["cookie", "bearer"] as AuthMode[])("사진 (%s)", (mode) => {
  async function setup(store: PhotoStore | null = createMemoryPhotoStore()) {
    const t = createTestApp({ deps: { photos: store } });
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const app = await newHtmlApp(t, owner, spaceId);
    const otherApp = await newHtmlApp(t, outsider, otherSpace);
    const up = (who: Agent, appId: string, bytes = JPEG, type = "image/jpeg") =>
      upload(t, who.headers, `${d(appId)}/photos`, bytes, type);
    const get = (who: Agent, appId: string, id: string) =>
      download(t, who.headers, `${d(appId)}/photos/${id}`);
    const list = (who: Agent, appId: string) => call(t, who, "GET", `${d(appId)}/photos`);
    const remove = (who: Agent, appId: string, id: string) =>
      call(t, who, "DELETE", `${d(appId)}/photos/${id}`);
    return { t, store, owner, friend, outsider, spaceId, app, otherApp, up, get, list, remove };
  }

  it("멤버가 올리면 다른 멤버도 같은 사진을 받고, 목록에 올린 사람이 보임", async () => {
    const { owner, friend, app, up, get, list } = await setup();
    const a = await up(friend, app, JPEG);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const b = await up(owner, app, PNG, "image/png");
    const c = await up(owner, app, WEBP, "image/webp");
    expect([b.status, c.status]).toEqual([201, 201]);

    const got = await get(owner, app, a.body.id);
    expect(got.status).toBe(200);
    expect(got.res.headers.get("content-type")).toBe("image/jpeg");
    expect(got.res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(got.res.headers.get("cache-control")).toContain("private");
    expect([...got.bytes]).toEqual([...JPEG]);
    expect((await get(friend, app, b.body.id)).res.headers.get("content-type")).toBe("image/png");

    const l = await list(friend, app);
    expect(l.status).toBe(200);
    expect(l.body.photos.map((p: { id: string }) => p.id)).toEqual([
      a.body.id,
      b.body.id,
      c.body.id,
    ]);
    expect(l.body.photos[0]).toMatchObject({
      type: "image/jpeg",
      size: JPEG.length,
      author: { name: "하니", isMe: true },
      canRemove: true,
    });
    expect(l.body.photos[1]).toMatchObject({
      author: { name: "민지", isMe: false },
      canRemove: false,
    });
    // 내부 사용자 id 는 나가지 않음
    expect(JSON.stringify(l.body)).not.toMatch(/userId/);
  });

  it("종류는 첫 바이트로 확인: 이미지가 아니면 400, 비었으면 400, 1MB 넘으면 413", async () => {
    const { app, owner, up } = await setup();
    const html = new TextEncoder().encode("<script>alert(1)</script>");
    expect((await up(owner, app, html, "image/jpeg")).status).toBe(400);
    expect((await up(owner, app, new Uint8Array(), "image/jpeg")).status).toBe(400);
    const big = new Uint8Array(PHOTO_MAX_BYTES + 1);
    big.set(JPEG.subarray(0, 4));
    expect((await up(owner, app, big)).status).toBe(413);
    // 말한 종류와 달라도 실제 종류로 저장
    const r = await up(owner, app, PNG, "image/jpeg");
    expect(r.status).toBe(201);
  });

  it("격리: 공간 밖 사람, 남의 앱 경로로 넣은 사진 id, 다른 엔진, 없는 id 는 모두 404", async () => {
    const { t, owner, outsider, spaceId, app, otherApp, up, get, list, remove } = await setup();
    const mine = (await up(owner, app)).body.id as string;
    const theirs = (await up(outsider, otherApp)).body.id as string;

    expect((await up(outsider, app)).status).toBe(404);
    expect((await get(outsider, app, mine)).status).toBe(404);
    expect((await list(outsider, app)).status).toBe(404);
    expect((await remove(outsider, app, mine)).status).toBe(404);
    // 내 앱 경로에 남의 사진 id
    expect((await get(owner, app, theirs)).status).toBe(404);
    expect((await remove(owner, app, theirs)).status).toBe(404);
    // 같은 공간의 다른 HTML 앱 경로로도 안 보임
    const sibling = await newHtmlApp(t, owner, spaceId, "다른 앱");
    expect((await get(owner, sibling, mine)).status).toBe(404);
    expect((await list(owner, sibling)).body.photos).toEqual([]);
    // HTML 앱이 아니면 사진 기능 자체가 없음
    const qna = await newApp(t, owner, spaceId, "qna");
    expect((await up(owner, qna)).status).toBe(404);
    expect((await list(owner, qna)).status).toBe(404);
    // 없는 id·id 모양이 아님
    expect((await get(owner, app, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await get(owner, app, "../x")).status).toBe(404);
    // _photos 는 collection() 으로 읽거나 쓸 수 없음
    expect((await call(t, owner, "GET", `${d(app)}/collections/_photos`)).status).not.toBe(200);
    expect(
      (await call(t, owner, "POST", `${d(app)}/collections/_photos`, { type: "x" })).status,
    ).not.toBe(201);
  });

  it("지우기: 올린 사람과 앱 만든 사람만, 지우면 저장소에서도 사라짐", async () => {
    const store = createMemoryPhotoStore();
    const { owner, friend, app, up, get, list, remove } = await setup(store);
    const byOwner = (await up(owner, app)).body.id as string;
    const byFriend = (await up(friend, app)).body.id as string;
    const byFriend2 = (await up(friend, app)).body.id as string;
    expect(store.keys()).toHaveLength(3);

    // 다른 멤버는 남의 사진을 못 지움
    const no = await remove(friend, app, byOwner);
    expect(no.status).toBe(403);
    // 올린 사람
    expect((await remove(friend, app, byFriend)).status).toBe(200);
    // 앱 만든 사람은 남이 올린 것도
    expect((await remove(owner, app, byFriend2)).status).toBe(200);
    expect((await get(owner, app, byFriend)).status).toBe(404);
    expect((await remove(friend, app, byFriend)).status).toBe(404);
    expect((await list(owner, app)).body.photos.map((p: { id: string }) => p.id)).toEqual([
      byOwner,
    ]);
    expect(store.keys()).toHaveLength(1);
    expect(store.keys()[0]).toContain(byOwner);
  });

  it("앱을 지우면 그 앱의 사진도 저장소에서 지움", async () => {
    const store = createMemoryPhotoStore();
    const { t, owner, friend, spaceId, app, up } = await setup(store);
    const keep = await newHtmlApp(t, owner, spaceId, "남길 앱");
    await up(owner, app);
    await up(friend, app);
    await up(owner, keep);
    expect(store.keys()).toHaveLength(3);
    expect((await call(t, owner, "DELETE", `/v1/apps/${app}`)).status).toBe(200);
    expect(store.keys()).toHaveLength(1);
    expect(store.keys()[0]).toContain(keep);
  });

  it("공간에서 모두 나가 공간이 지워지면 그 공간 사진만 저장소에서 지움", async () => {
    const store = createMemoryPhotoStore();
    const { t, owner, friend, outsider, spaceId, app, otherApp, up } = await setup(store);
    const second = await newHtmlApp(t, owner, spaceId, "둘째 앱");
    await up(owner, app);
    await up(friend, second);
    await up(outsider, otherApp);
    expect(store.keys()).toHaveLength(3);
    // 한 명이 나가도 공간은 남으므로 사진도 그대로
    expect((await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect(store.keys()).toHaveLength(3);
    // 마지막 멤버가 나가면 공간이 지워지고, 두 앱의 사진이 모두 사라짐(남의 공간 사진은 남음)
    const last = await call(t, owner, "POST", `/v1/spaces/${spaceId}/leave`, {});
    expect(last.body).toMatchObject({ spaceDeleted: true });
    expect(store.keys()).toHaveLength(1);
    expect(store.keys()[0]).toContain(otherApp);
    const left = await db.select().from(appRecords).where(eq(appRecords.spaceId, spaceId));
    expect(left.filter((r) => r.collection === "_photos" && !r.deletedAt)).toHaveLength(0);
  });

  it("링크 참여자는 사진을 올리지도 보지도 못함(403)", async () => {
    const { t, owner, app, up } = await setup();
    const id = (await up(owner, app)).body.id as string;
    await db
      .update(apps)
      .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
      .where(eq(apps.id, app));
    const token = await openLink(t, owner, app, { visibility: "public", nicknameMode: "required" });
    const guest = await joinLink(t, mode, token, "손님");
    const base = `/v1/l/${token}/data/photos`;
    expect((await upload(t, guest.headers, base, JPEG)).status).toBe(403);
    expect((await download(t, guest.headers, `${base}/${id}`)).status).toBe(403);
    expect((await call(t, null, "GET", base, undefined, guest.headers)).status).toBe(403);
  });

  it("한도: 사람마다 분당 10장, 공간마다 정해진 장수", async () => {
    const { t, owner, friend, spaceId, app, up } = await setup();
    for (let i = 0; i < 10; i++) expect((await up(owner, app)).status).toBe(201);
    expect((await up(owner, app)).status).toBe(429);
    // 다른 사람은 따로 셈, 1분 지나면 다시
    expect((await up(friend, app)).status).toBe(201);
    t.clock.advanceMs(60_000);
    expect((await up(owner, app)).status).toBe(201);

    // 공간 한도: 같은 공간의 다른 앱까지 합쳐 셈
    const other = await newHtmlApp(t, owner, spaceId, "다른 앱");
    const rows = Array.from({ length: PHOTO_SPACE_MAX - 12 }, () => ({
      appId: other,
      spaceId,
      collection: "_photos",
      authorUserId: owner.userId,
      data: { type: "image/jpeg", size: 1 },
    }));
    await db.insert(appRecords).values(rows);
    const full = await up(friend, app);
    expect(full.status).toBe(409);
    expect(full.body.error.message).toContain(`${PHOTO_SPACE_MAX}장`);
  });

  it("저장소가 꽉 차면 사람용 말로 알리고 정보는 남기지 않음, 저장소가 없으면 503", async () => {
    const full: PhotoStore = {
      put: async () => {
        throw new PhotoStoreFullError("KV put() limit exceeded for the day.");
      },
      get: async () => null,
      delete: async () => {},
    };
    const a = await setup(full);
    const r = await a.up(a.owner, a.app);
    expect(r.status).toBe(409);
    expect(r.body.error.message).toContain("오늘은 사진을 더 올릴 수 없어요");
    expect((await a.list(a.owner, a.app)).body.photos).toEqual([]);

    const none = await setup(null);
    expect((await none.up(none.owner, none.app)).status).toBe(503);
  });
});
