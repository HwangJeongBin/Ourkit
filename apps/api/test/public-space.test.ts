import { describe, expect, it } from "vitest";
import { gcall, joinLink, newApp } from "./app-helpers";
import { type Agent, type AuthMode, call, createTestApp, fakePush, login } from "./helpers";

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
