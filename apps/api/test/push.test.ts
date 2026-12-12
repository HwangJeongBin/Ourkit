import { PUSH_RECORD_INTERVAL_MS } from "@ourkit/schema";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { objectParticle } from "../src/services/push";
import { addMember, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import {
  type Agent,
  type AuthMode,
  type TestApp,
  WEB,
  call,
  createTestApp,
  db,
  fakePush,
  login,
} from "./helpers";

/**
 * 알림(4-3): 같은 공간 멤버에게만, 끈 사람에게는 보내지 않고, 기록 내용은 넣지 않습니다.
 */
const tokenOf = (who: Agent | string) =>
  `fcm-${typeof who === "string" ? who : who.userId}-${"x".repeat(32)}`;
const col = (appId: string, name = "answers") => `/v1/apps/${appId}/data/collections/${name}`;
const SECRET_TEXT = "아무도-몰라야-할-답";

describe.each(["cookie", "bearer"] as AuthMode[])("알림 (%s)", (mode) => {
  async function setup() {
    const push = fakePush();
    const t = createTestApp({ deps: { push: push.sender } });
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const third = await login(t, "다니엘", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner, "우리 셋");
    await addMember(t, owner, spaceId, friend);
    await addMember(t, owner, spaceId, third);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const appId = await newApp(t, owner, spaceId, "qna");
    for (const who of [owner, friend, third, outsider]) await register(t, who);
    await t.settle();
    push.sent.length = 0;
    const got = () => push.sent.map((s) => s.token);
    return { t, push, owner, friend, third, outsider, spaceId, otherSpace, appId, got };
  }

  async function register(t: TestApp, who: Agent, token = tokenOf(who)) {
    const r = await call(t, who, "POST", "/v1/push/devices", { token, platform: "android" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }

  async function answer(t: TestApp, who: Agent, appId: string, text = SECRET_TEXT) {
    const r = await call(t, who, "POST", col(appId), { questionId: "q1", text });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
  }

  it("새 기록: 같은 공간의 다른 멤버만 받고, 쓴 사람·다른 공간 사람은 받지 않음", async () => {
    const { t, push, owner, friend, third, outsider, appId, got } = await setup();
    await answer(t, friend, appId);
    expect(got().sort()).toEqual([tokenOf(owner), tokenOf(third)].sort());
    expect(got()).not.toContain(tokenOf(outsider));
    expect(got()).not.toContain(tokenOf(friend));
    expect(push.sent[0]?.msg).toEqual({
      title: "우리 셋",
      body: "하니님이 'qna 앱'에 새 기록을 남겼어요",
      path: `/a/${appId}`,
      kind: "added",
    });
  });

  it("알림에 기록 내용은 들어가지 않음", async () => {
    const { t, push, friend, appId } = await setup();
    await answer(t, friend, appId, SECRET_TEXT);
    expect(push.sent.length).toBeGreaterThan(0);
    expect(JSON.stringify(push.sent)).not.toContain(SECRET_TEXT);
  });

  it("다른 공간의 기록은 이 공간 사람에게 가지 않음", async () => {
    const { t, owner, friend, third, outsider, otherSpace, got } = await setup();
    const otherApp = await newApp(t, outsider, otherSpace, "qna");
    await answer(t, outsider, otherApp);
    expect(got()).toEqual([]);
    for (const who of [owner, friend, third]) expect(got()).not.toContain(tokenOf(who));
  });

  it("공간 알림·앱 알림을 끈 사람은 받지 않고, 다시 켜면 받음", async () => {
    const { t, owner, friend, third, spaceId, appId, got } = await setup();
    expect((await call(t, owner, "GET", `/v1/spaces/${spaceId}/push`)).body).toEqual({
      muted: false,
    });
    expect(
      (await call(t, owner, "PUT", `/v1/spaces/${spaceId}/push`, { muted: true })).status,
    ).toBe(200);
    expect((await call(t, third, "PUT", `/v1/apps/${appId}/push`, { muted: true })).status).toBe(
      200,
    );
    expect((await call(t, owner, "GET", `/v1/spaces/${spaceId}/push`)).body).toEqual({
      muted: true,
    });
    expect((await call(t, third, "GET", `/v1/apps/${appId}/push`)).body).toEqual({
      muted: true,
    });
    await answer(t, friend, appId);
    expect(got()).toEqual([]);

    // 앱 끄기는 그 앱에만: 같은 공간의 다른 앱 기록은 받음
    const app2 = await newApp(t, owner, spaceId, "qna");
    await answer(t, friend, app2);
    expect(got()).toEqual([tokenOf(third)]);

    await call(t, owner, "PUT", `/v1/spaces/${spaceId}/push`, { muted: false });
    await call(t, third, "PUT", `/v1/apps/${appId}/push`, { muted: false });
    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    await answer(t, friend, appId);
    expect(got().slice(1).sort()).toEqual([tokenOf(owner), tokenOf(third)].sort());
  });

  it("끄기 설정: 내 공간·앱이 아니면 404", async () => {
    const { t, outsider, spaceId, appId } = await setup();
    for (const [m, body] of [
      ["GET", undefined],
      ["PUT", { muted: true }],
    ] as const) {
      expect((await call(t, outsider, m, `/v1/spaces/${spaceId}/push`, body)).status).toBe(404);
      expect((await call(t, outsider, m, `/v1/apps/${appId}/push`, body)).status).toBe(404);
    }
    expect((await call(t, null, "GET", `/v1/spaces/${spaceId}/push`)).status).toBe(401);
    expect(
      (
        await call(
          t,
          null,
          "POST",
          "/v1/push/devices",
          { token: tokenOf("x"), platform: "ios" },
          { origin: WEB },
        )
      ).status,
    ).toBe(401);
  });

  it("같은 앱의 새 기록은 사람마다 10분에 한 번", async () => {
    const { t, friend, third, appId, got } = await setup();
    await answer(t, friend, appId);
    await answer(t, third, appId);
    // 하니 글 → 민지·다니엘, 다니엘 글 → 하니만(민지는 10분 안에 이미 받음)
    expect(got().filter((x) => x === tokenOf(third))).toHaveLength(1);
    expect(got().filter((x) => x === tokenOf(friend))).toHaveLength(1);
    const before = got().length;
    await answer(t, friend, appId);
    expect(got().length).toBe(before);

    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    await answer(t, friend, appId);
    expect(got().length).toBeGreaterThan(before);
  });

  it("링크 참여자가 써도 받는 사람은 공간 멤버뿐", async () => {
    const { t, owner, friend, appId, got, push } = await setup();
    const token = await openLink(t, owner, appId, { nicknameMode: "required" });
    const g = await joinLink(t, mode, token, "손님");
    const r = await gcall(t, g, "POST", `/v1/l/${token}/data/collections/answers`, {
      questionId: "q1",
      text: SECRET_TEXT,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
    expect(got()).toContain(tokenOf(owner));
    expect(got()).toContain(tokenOf(friend));
    expect(push.sent[0]?.msg.body).toBe("손님님이 'qna 앱'에 새 기록을 남겼어요");
    expect(JSON.stringify(push.sent)).not.toContain(SECRET_TEXT);
  });

  it("나간 멤버·로그아웃한 기기에는 보내지 않음", async () => {
    const { t, owner, friend, third, spaceId, appId, got } = await setup();
    expect((await call(t, third, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect((await call(t, owner, "POST", "/v1/auth/logout", {})).status).toBe(200);
    await answer(t, friend, appId);
    expect(got()).toEqual([]);
    const left = await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM push_devices WHERE user_id = ${owner.userId}`,
    );
    expect(left[0]?.n).toBe(0);
  });

  it("깜짝 숨김의 주인공에게는 새 기록 알림을 보내지 않음", async () => {
    const { t, owner, friend, third, spaceId, got } = await setup();
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "롤링페이퍼",
      html: "<!doctype html><html><head></head><body>몰래</body></html>",
    });
    const app = r.body.id as string;
    const s = await call(t, owner, "PUT", `/v1/apps/${app}/surprise`, {
      userId: friend.userId,
      revealAt: "2026-12-10T09:00:00+09:00",
    });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(
      (await call(t, third, "POST", `/v1/apps/${app}/data/collections/papers`, { msg: "축하" }))
        .status,
    ).toBe(201);
    await t.settle();
    expect(got()).toEqual([tokenOf(owner)]);
  });

  async function add(t: TestApp, who: Agent, appId: string) {
    const r = await call(t, who, "POST", col(appId), { questionId: "q1", text: "처음 답" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
    return r.body.id as string;
  }
  async function edit(t: TestApp, who: Agent, appId: string, id: string, text = SECRET_TEXT) {
    const r = await call(t, who, "PATCH", `${col(appId)}/${id}`, { text });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await t.settle();
  }

  it("기록 수정: 다른 멤버만 '업데이트했어요'를 받고, 고친 사람·내용은 없음", async () => {
    const { t, push, owner, friend, third, outsider, appId, got } = await setup();
    const id = await add(t, friend, appId);
    push.sent.length = 0;
    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    await edit(t, friend, appId, id);
    expect(got().sort()).toEqual([tokenOf(owner), tokenOf(third)].sort());
    expect(got()).not.toContain(tokenOf(friend));
    expect(got()).not.toContain(tokenOf(outsider));
    expect(push.sent[0]?.msg).toEqual({
      title: "우리 셋",
      body: "하니님이 'qna 앱'을 업데이트했어요",
      path: `/a/${appId}`,
      kind: "updated",
    });
    expect(JSON.stringify(push.sent)).not.toContain(SECRET_TEXT);
  });

  it("추가·수정은 합쳐서 10분에 한 번, 삭제는 알리지 않음", async () => {
    const { t, push, friend, appId, got } = await setup();
    const id = await add(t, friend, appId);
    const first = got().length;
    expect(first).toBe(2);
    await edit(t, friend, appId, id);
    expect(got().length).toBe(first);
    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    const r = await call(t, friend, "DELETE", `${col(appId)}/${id}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    await t.settle();
    expect(push.sent.length).toBe(first);
  });

  it("수정 알림도 끈 사람·다른 공간에는 가지 않음", async () => {
    const { t, owner, friend, third, outsider, spaceId, otherSpace, appId, got, push } =
      await setup();
    const id = await add(t, friend, appId);
    const otherApp = await newApp(t, outsider, otherSpace, "qna");
    const oid = await add(t, outsider, otherApp);
    await call(t, owner, "PUT", `/v1/spaces/${spaceId}/push`, { muted: true });
    await call(t, third, "PUT", `/v1/apps/${appId}/push`, { muted: true });
    push.sent.length = 0;
    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    await edit(t, friend, appId, id);
    await edit(t, outsider, otherApp, oid);
    expect(got()).toEqual([]);
  });

  it("직접 만든 앱: 함께 쓰는 칸 저장·점수 등록은 알리고, 나만 보는 칸은 알리지 않음", async () => {
    const { t, push, owner, friend, third, spaceId, got } = await setup();
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "저녁 게임",
      html: "<!doctype html><html><head></head><body>게임</body></html>",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const app = r.body.id as string;
    const d = `/v1/apps/${app}/data`;

    const me = await call(t, friend, "PUT", `${d}/kv/me/diary`, { value: SECRET_TEXT });
    expect(me.status, JSON.stringify(me.body)).toBe(200);
    await t.settle();
    expect(got()).toEqual([]);

    const shared = await call(t, owner, "PUT", `${d}/kv/shared/state`, { value: SECRET_TEXT });
    expect(shared.status, JSON.stringify(shared.body)).toBe(200);
    await t.settle();
    expect(got().sort()).toEqual([tokenOf(friend), tokenOf(third)].sort());
    expect(push.sent[0]?.msg.body).toBe("민지님이 '저녁 게임'을 업데이트했어요");

    push.sent.length = 0;
    t.clock.advanceMs(PUSH_RECORD_INTERVAL_MS);
    const sc = await call(t, friend, "POST", `${d}/scores/game`, { score: 10 });
    expect(sc.status, JSON.stringify(sc.body)).toBe(200);
    await t.settle();
    expect(got().sort()).toEqual([tokenOf(owner), tokenOf(third)].sort());
    expect(push.sent[0]?.msg.body).toBe("하니님이 '저녁 게임'에 새 기록을 남겼어요");
    expect(JSON.stringify(push.sent)).not.toContain(SECRET_TEXT);
  });

  it("없어진 기기(gone)는 지움", async () => {
    const { t, push, owner, friend, appId } = await setup();
    push.gone.add(tokenOf(owner));
    await answer(t, friend, appId);
    const rows = await db.execute<{ user_id: string }>(sql`SELECT user_id FROM push_devices`);
    expect(rows.map((x) => x.user_id)).not.toContain(owner.userId);
    expect(rows).toHaveLength(3);
  });

  it("새 멤버: 기존 멤버에게 알리고, 들어온 사람·공간을 끈 사람·다른 공간에는 보내지 않음", async () => {
    const { t, push, owner, friend, third, outsider, spaceId, got } = await setup();
    await call(t, third, "PUT", `/v1/spaces/${spaceId}/push`, { muted: true });
    const newbie = await login(t, "혜인", mode);
    await register(t, newbie);
    const inv = await call(t, owner, "POST", `/v1/spaces/${spaceId}/invites`, {});
    expect((await call(t, newbie, "POST", `/v1/invites/${inv.body.token}/accept`, {})).status).toBe(
      200,
    );
    await t.settle();
    expect(got().sort()).toEqual([tokenOf(owner), tokenOf(friend)].sort());
    expect(push.sent[0]?.msg).toEqual({
      title: "우리 셋",
      body: "혜인님이 들어왔어요",
      path: `/s/${spaceId}`,
      kind: "member",
    });
    for (const who of [newbie, third, outsider]) expect(got()).not.toContain(tokenOf(who));

    // 이미 멤버가 다시 수락하면 알리지 않음
    push.sent.length = 0;
    await call(t, newbie, "POST", `/v1/invites/${inv.body.token}/accept`, {});
    await t.settle();
    expect(got()).toEqual([]);
  });

  it("같은 기기를 다른 계정으로 등록하면 새 계정 것으로 옮겨지고, 토큰은 암호문으로만 저장", async () => {
    const { t, owner, friend, appId, got } = await setup();
    await register(t, friend, tokenOf(owner));
    const rows = await db.execute<{ id: string; token_enc: string; user_id: string }>(
      sql`SELECT id, token_enc, user_id FROM push_devices`,
    );
    const raw = JSON.stringify(rows);
    expect(raw).not.toContain(tokenOf(owner));
    expect(rows.filter((x) => x.user_id === owner.userId)).toHaveLength(0);

    await answer(t, friend, appId);
    expect(got()).not.toContain(tokenOf(owner));
  });

  it("기기 해제와 회원 탈퇴는 기기·설정을 지움", async () => {
    const { t, owner, friend, spaceId } = await setup();
    expect(
      (await call(t, owner, "DELETE", "/v1/push/devices", { token: tokenOf(owner) })).status,
    ).toBe(200);
    await call(t, friend, "PUT", `/v1/spaces/${spaceId}/push`, { muted: true });
    expect((await call(t, friend, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    const count = async (table: string, userId: string) =>
      (
        await db.execute<{ n: number }>(
          sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE user_id = ${userId}`,
        )
      )[0]?.n;
    expect(await count("push_devices", owner.userId)).toBe(0);
    expect(await count("push_devices", friend.userId)).toBe(0);
    expect(await count("push_mutes", friend.userId)).toBe(0);
  });

  it("알림 보내기가 꺼져 있어도(FCM 키 없음) 기록·등록은 그대로", async () => {
    const t = createTestApp();
    const u = await login(t, "민지", mode);
    const v = await login(t, "하니", mode);
    const spaceId = await newSpace(t, u);
    await addMember(t, u, spaceId, v);
    await register(t, v);
    const appId = await newApp(t, u, spaceId, "qna");
    await answer(t, u, appId);
  });
});

describe("알림 문구 조사", () => {
  it("받침에 따라 을/를, 한글이 아니면 을(를)", () => {
    expect(objectParticle("우리 투표")).toBe("를");
    expect(objectParticle("qna 앱")).toBe("을");
    expect(objectParticle("Game")).toBe("을(를)");
  });
});
