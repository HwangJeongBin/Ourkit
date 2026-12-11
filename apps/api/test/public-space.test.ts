import { describe, expect, it } from "vitest";
import { blockLink } from "../src/services/reports";
import { addMember, gcall, joinLink, newApp, newSpace } from "./app-helpers";
import { type Agent, type AuthMode, call, createTestApp, db, fakePush, login } from "./helpers";

/**
 * 공개 공간(7-3, 설계: docs/space-kinds-design.md 3장): 앱은 처음부터 링크가 켜지고,
 * 멤버 전용 템플릿·직접 만든 HTML 은 만들 수 없고, 참여자가 남기면 만든 사람에게 알림.
 */
const HTML = "<!doctype html><html><head><title>앱</title></head><body>안녕</body></html>";

describe.each(["cookie", "bearer"] as AuthMode[])("공개 공간 (%s)", (mode) => {
  async function setup() {
    const push = fakePush();
    const t = createTestApp({ deps: { push: push.sender } });
    const owner = await login(t, "민지", mode);
    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    expect(pub.status).toBe(201);
    return { t, push, owner, spaceId: pub.body.id as string };
  }
  const apps = (t: ReturnType<typeof createTestApp>, who: Agent, spaceId: string) =>
    call(t, who, "GET", `/v1/spaces/${spaceId}/apps`);

  it("앱을 만들면 링크가 바로 켜지고, 목록에 링크 주소·참여자 수가 보임", async () => {
    const { t, owner, spaceId } = await setup();
    const created = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "qna",
      templateId: "about-me",
      title: "나에 대해 답해줘",
      config: { questions: [{ id: "q1", text: "나의 첫인상은?" }] },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.linkEnabled).toBe(true);
    const appId = created.body.id as string;

    const link = await call(t, owner, "GET", `/v1/apps/${appId}/link`);
    expect(link.body).toMatchObject({ enabled: true, visibility: "group" });
    const token = link.body.token as string;

    let list = await apps(t, owner, spaceId);
    expect(list.body.apps[0]).toMatchObject({
      linkEnabled: true,
      linkUrl: link.body.url,
      participantCount: 0,
    });

    // 비회원 두 명이 참여
    await joinLink(t, mode, token, "손님1");
    await joinLink(t, mode, token, "손님2");
    list = await apps(t, owner, spaceId);
    expect(list.body.apps[0].participantCount).toBe(2);

    // 링크를 끄면 주소는 내려가지 않음(참여자 수는 그대로)
    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { enabled: false });
    list = await apps(t, owner, spaceId);
    expect(list.body.apps[0]).toMatchObject({
      linkEnabled: false,
      linkUrl: null,
      participantCount: 2,
    });
  });

  it("체크리스트처럼 링크로 쓰는 앱도 바로 참여할 수 있음", async () => {
    const { t, owner, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId, "checklist");
    const link = await call(t, owner, "GET", `/v1/apps/${appId}/link`);
    expect(link.body.enabled).toBe(true);
    const g = await joinLink(t, mode, link.body.token, "손님");
    const r = await gcall(t, g, "GET", `/v1/l/${link.body.token}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  });

  it("멤버 전용 템플릿·직접 만든 HTML 은 만들 수 없고, 링크 공유되는 HTML 템플릿은 됨", async () => {
    const { t, owner, spaceId } = await setup();
    const base = `/v1/spaces/${spaceId}/apps`;
    for (const templateId of ["manitto", "anniversary", "heart-together"]) {
      const r = await call(t, owner, "POST", base, { engine: "html", templateId, title: "x" });
      expect(r.status, templateId).toBe(403);
      expect(r.body.error.code).toBe("public_space");
    }
    const own = await call(t, owner, "POST", base, { engine: "html", title: "내 앱", html: HTML });
    expect(own.status).toBe(403);
    expect(own.body.error.code).toBe("public_space");

    const ok = await call(t, owner, "POST", base, {
      engine: "html",
      templateId: "balance-game",
      title: "밸런스 게임",
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.linkEnabled).toBe(true);

    // 코드를 바꿔 직접 만든 앱이 되는 것도 막음(4-4까지)
    const up = await call(t, owner, "PUT", `/v1/apps/${ok.body.id}/html`, {
      version: ok.body.version,
      html: HTML,
    });
    expect(up.status).toBe(403);
    expect(up.body.error.code).toBe("public_space");
    expect((await call(t, owner, "GET", `/v1/apps/${ok.body.id}/link`)).body.enabled).toBe(true);
  });

  it("함께 쓰는 공간은 그대로: 링크는 꺼진 채 만들어지고 마니또도 됨", async () => {
    const { t, owner } = await setup();
    const group = await call(t, owner, "POST", "/v1/spaces", { name: "우리 둘", kind: "couple" });
    const base = `/v1/spaces/${group.body.id}/apps`;
    const m = await call(t, owner, "POST", base, {
      engine: "html",
      templateId: "manitto",
      title: "x",
    });
    expect(m.status).toBe(201);
    expect(m.body.linkEnabled).toBe(false);
    const list = await apps(t, owner, group.body.id);
    expect(list.body.apps[0]).toMatchObject({ linkUrl: null, participantCount: 0 });
  });

  it("참여자가 남기면 만든 사람에게 알림", async () => {
    const { t, push, owner, spaceId } = await setup();
    const reg = await call(t, owner, "POST", "/v1/push/devices", {
      token: `fcm-${owner.userId}-${"x".repeat(32)}`,
      platform: "android",
    });
    expect(reg.status).toBe(200);
    const appId = await newApp(t, owner, spaceId, "qna");
    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { nicknameMode: "required" });
    const token = (await call(t, owner, "GET", `/v1/apps/${appId}/link`)).body.token as string;
    const g = await joinLink(t, mode, token, "손님");
    const r = await gcall(t, g, "POST", `/v1/l/${token}/data/collections/answers`, {
      questionId: "q1",
      text: "반가워요",
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
    expect(push.sent.map((s) => s.msg.body)).toEqual(["손님님이 'qna 앱'에 새 기록을 남겼어요"]);
  });
});

/** 공개 공간 대표 페이지(7-4): 소유자가 켜면 로그인 없이 열린 링크 앱 목록을 봄 */
describe.each(["cookie", "bearer"] as AuthMode[])("공개 페이지 (%s)", (mode) => {
  it("켜면 주소가 생기고, 로그인 없이 열린 링크 앱만 보임", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    const spaceId = pub.body.id as string;
    const page = `/v1/spaces/${spaceId}/page`;

    expect((await call(t, owner, "GET", page)).body).toEqual({ enabled: false, url: null });
    const on = await call(t, owner, "PUT", page, { enabled: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body.enabled).toBe(true);
    expect(on.body.url).toMatch(/\/p\/[A-Za-z0-9_-]{22}$/);
    const token = (on.body.url as string).split("/p/")[1];
    // 다시 켜도 같은 주소
    expect((await call(t, owner, "PUT", page, { enabled: true })).body.url).toBe(on.body.url);

    const qna = await newApp(t, owner, spaceId, "qna");
    const off = await newApp(t, owner, spaceId, "checklist");
    const closed = await newApp(t, owner, spaceId, "message");
    await call(t, owner, "PUT", `/v1/apps/${off}/link`, { enabled: false });
    await blockLink(db, closed, t.clock.now());
    const qnaLink = (await call(t, owner, "GET", `/v1/apps/${qna}/link`)).body;

    const view = await call(t, null, "GET", `/v1/public/p/${token}`);
    expect(view.status, JSON.stringify(view.body)).toBe(200);
    expect(view.res.headers.get("cache-control")).toBe("no-store");
    expect(view.body).toEqual({
      spaceName: "내 질문함",
      apps: [
        {
          title: "qna 앱",
          description: "답해 주세요",
          emoji: "✨",
          engine: "qna",
          theme: "cream",
          url: qnaLink.url,
        },
      ],
    });

    // 새 주소를 만들면 예전 주소는 열리지 않음, 끄면 아무 주소도 안 열림
    const again = await call(t, owner, "PUT", page, { enabled: true, regenerate: true });
    expect(again.body.url).not.toBe(on.body.url);
    expect((await call(t, null, "GET", `/v1/public/p/${token}`)).status).toBe(404);
    const token2 = (again.body.url as string).split("/p/")[1];
    expect((await call(t, null, "GET", `/v1/public/p/${token2}`)).status).toBe(200);
    expect((await call(t, owner, "PUT", page, { enabled: false })).body).toEqual({
      enabled: false,
      url: null,
    });
    expect((await call(t, null, "GET", `/v1/public/p/${token2}`)).status).toBe(404);
    expect((await call(t, null, "GET", "/v1/public/p/not-a-token")).status).toBe(404);
  });

  it("함께 쓰는 공간에는 없고, 공간 밖 사람은 바꿀 수 없음", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const outsider = await login(t, "해린", mode);
    const group = await newSpace(t, owner, "우리 둘");
    await addMember(t, owner, group, friend);
    for (const r of [
      await call(t, owner, "GET", `/v1/spaces/${group}/page`),
      await call(t, owner, "PUT", `/v1/spaces/${group}/page`, { enabled: true }),
    ]) {
      expect(r.status).toBe(409);
      expect(r.body.error.code).toBe("public_space");
    }
    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    const r = await call(t, outsider, "PUT", `/v1/spaces/${pub.body.id}/page`, { enabled: true });
    expect(r.status).toBe(404);
    expect((await call(t, null, "GET", `/v1/spaces/${pub.body.id}/page`)).status).toBe(401);
  });

  it("공간이 없어지면 페이지도 닫힘", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    const on = await call(t, owner, "PUT", `/v1/spaces/${pub.body.id}/page`, { enabled: true });
    const token = (on.body.url as string).split("/p/")[1];
    expect((await call(t, owner, "POST", `/v1/spaces/${pub.body.id}/leave`, {})).status).toBe(200);
    expect((await call(t, null, "GET", `/v1/public/p/${token}`)).status).toBe(404);
  });
});
