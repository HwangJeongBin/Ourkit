import { FEEDBACK_DAILY_MAX, FEEDBACK_RETENTION_DAYS } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { feedback } from "../src/db/schema";
import { countFixByTemplate, listFeedback, replyFeedback } from "../src/services/feedback";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

/**
 * 의견 보내기·템플릿 요청(4+1): 로그인한 사람만, 하루 한도, 운영자 알림에 글을 싣고 이름은 싣지 않음,
 * 운영자가 답하면 다음 방문 때 한 번 보여 줌, 탈퇴하거나 1년이 지나면 지움.
 */
const body = (extra: Record<string, unknown> = {}) => ({
  kind: "template",
  text: "  친구들과 여행 경비 나누기  ",
  spaceKind: "friends",
  from: "templates",
  platform: "web",
  appVer: "abc1234",
  ...extra,
});

describe.each(["cookie", "bearer"] as AuthMode[])("의견 보내기 (%s)", (mode) => {
  it("보내면 저장하고 운영자에게 알림(글은 싣고 이름은 싣지 않음)", async () => {
    const alerts: string[] = [];
    const t = createTestApp({ deps: { opsAlert: { send: async (x) => void alerts.push(x) } } });
    const me = await login(t, "민지", mode);
    const r = await call(t, me, "POST", "/v1/feedback", body());
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();

    const [row] = await db.select().from(feedback);
    expect(row).toMatchObject({
      id: r.body.id,
      userId: me.userId,
      kind: "template",
      text: "친구들과 여행 경비 나누기",
      spaceKind: "friends",
      from: "templates",
      repliedAt: null,
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("원하는 템플릿 · 친구·모임 공간 · templates 화면");
    expect(alerts[0]).toContain("친구들과 여행 경비 나누기");
    expect(alerts[0]).toContain(`mod -- reply ${r.body.id}`);
    expect(alerts[0]).not.toContain("민지");
  });

  it("로그인 안 하면 401, 빈 글·모르는 종류·너무 긴 글은 400", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    expect((await call(t, null, "POST", "/v1/feedback", body(), { origin: WEB })).status).toBe(401);
    for (const bad of [
      { text: "   " },
      { kind: "x" },
      { text: "가".repeat(1001) },
      { from: "A b" },
    ])
      expect((await call(t, me, "POST", "/v1/feedback", body(bad))).status).toBe(400);
    // 종류만 있으면 됨(공간 종류·화면은 없어도)
    const ok = await call(t, me, "POST", "/v1/feedback", {
      kind: "bad",
      text: "글씨가 작아요",
      platform: "android",
      appVer: "1",
    });
    expect(ok.status).toBe(201);
    expect(await db.select().from(feedback)).toHaveLength(1);
  });

  it("템플릿 고쳐 주세요: 기본 템플릿 id 와 함께 저장, 알림에 템플릿 이름, 템플릿별로 모아 봄", async () => {
    const alerts: string[] = [];
    const t = createTestApp({ deps: { opsAlert: { send: async (x) => void alerts.push(x) } } });
    const me = await login(t, "민지", mode);
    const fix = (extra: Record<string, unknown> = {}) =>
      body({
        kind: "fix",
        text: "질문을 10개까지 넣고 싶어요",
        from: "app",
        templateId: "about-me",
        ...extra,
      });
    const r = await call(t, me, "POST", "/v1/feedback", fix());
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
    expect(alerts[0]).toContain("나에 대해 답해줘(about-me) · 친구·모임 공간 · app 화면");
    expect(alerts[0]?.startsWith("💬 템플릿 고쳐 주세요 · ")).toBe(true);

    // fix 에는 templateId 가 꼭, 다른 종류에는 붙이지 않음. 모르는 템플릿·사용자가 올린 앱은 400
    for (const bad of [
      { templateId: undefined },
      { kind: "idea" },
      { templateId: "nope-template" },
      { templateId: "u-0b5a1f7e-3a3b-4c1d-9a55-111111111111" },
      { templateId: "About Me" },
    ])
      expect((await call(t, me, "POST", "/v1/feedback", fix(bad))).status).toBe(400);

    await call(t, me, "POST", "/v1/feedback", fix({ text: "색을 바꾸고 싶어요" }));
    await call(
      t,
      me,
      "POST",
      "/v1/feedback",
      fix({ templateId: "dinner-menu", text: "메뉴 추가" }),
    );
    await call(t, me, "POST", "/v1/feedback", body({ kind: "idea", text: "다른 의견" }));
    await replyFeedback(db, r.body.id, "다음 주에 늘릴게요", t.clock.now());

    expect(await countFixByTemplate(db)).toEqual([
      { templateId: "about-me", n: 2, open: 1 },
      { templateId: "dinner-menu", n: 1, open: 1 },
    ]);
    const one = await listFeedback(db, { templateId: "about-me" });
    expect(one.map((x) => x.text).sort()).toEqual([
      "색을 바꾸고 싶어요",
      "질문을 10개까지 넣고 싶어요",
    ]);
    expect(one.every((x) => x.kind === "fix" && x.from === "app")).toBe(true);
    // 답이 오면 홈에도 템플릿 고치기로 보임
    const list = await call(t, me, "GET", "/v1/me/feedback/replies");
    expect(list.body.items[0]).toMatchObject({ kind: "fix", reply: "다음 주에 늘릴게요" });
  });

  it(`하루 ${FEEDBACK_DAILY_MAX}개까지, 하루가 지나면 다시`, async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    for (let i = 0; i < FEEDBACK_DAILY_MAX; i++)
      expect((await call(t, me, "POST", "/v1/feedback", body({ text: `글 ${i}` }))).status).toBe(
        201,
      );
    const over = await call(t, me, "POST", "/v1/feedback", body());
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe("rate_limited");
    t.clock.advanceDays(1);
    expect((await call(t, me, "POST", "/v1/feedback", body())).status).toBe(201);
  });

  it("운영자가 답하면 보낸 사람에게만 한 번 보이고, 다시 답하면 다시 보임", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const other = await login(t, "해린", mode);
    const long = `${"여행 경비를 나누는 앱이 있으면 좋겠어요 ".repeat(5)}끝`;
    const a = (await call(t, me, "POST", "/v1/feedback", body({ text: long }))).body.id as string;
    await call(t, me, "POST", "/v1/feedback", body({ kind: "good", text: "잘 쓰고 있어요" }));

    expect((await call(t, me, "GET", "/v1/me/feedback/replies")).body.items).toEqual([]);
    expect((await listFeedback(db)).map((x) => x.kind).sort()).toEqual(["good", "template"]);
    expect(await replyFeedback(db, a, "   ", t.clock.now())).toBe(false);
    expect(await replyFeedback(db, a, "  다음 주에 넣을게요  ", t.clock.now())).toBe(true);
    expect((await listFeedback(db)).map((x) => x.kind)).toEqual(["good"]);

    const list = await call(t, me, "GET", "/v1/me/feedback/replies");
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({
      id: a,
      kind: "template",
      reply: "다음 주에 넣을게요",
    });
    expect(list.body.items[0].text).toHaveLength(61);
    expect(list.body.items[0].text.endsWith("…")).toBe(true);
    expect((await call(t, other, "GET", "/v1/me/feedback/replies")).body.items).toEqual([]);
    // 남의 것은 봤다고 표시할 수 없음
    expect((await call(t, other, "POST", `/v1/me/feedback/${a}/seen`, {})).status).toBe(404);
    expect((await call(t, me, "POST", "/v1/me/feedback/nope/seen", {})).status).toBe(404);

    expect((await call(t, me, "POST", `/v1/me/feedback/${a}/seen`, {})).status).toBe(200);
    expect((await call(t, me, "GET", "/v1/me/feedback/replies")).body.items).toEqual([]);
    await replyFeedback(db, a, "넣었어요!", t.clock.now());
    const again = await call(t, me, "GET", "/v1/me/feedback/replies");
    expect(again.body.items.map((x: { reply: string }) => x.reply)).toEqual(["넣었어요!"]);
  });

  it("탈퇴하면 지우고, 1년이 지난 것은 새로 받을 때 지움", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    await call(t, friend, "POST", "/v1/feedback", body());
    await call(t, me, "POST", "/v1/feedback", body());
    expect((await call(t, friend, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    expect((await db.select().from(feedback)).map((x) => x.userId)).toEqual([me.userId]);

    const old = new Date(t.clock.now().getTime() - (FEEDBACK_RETENTION_DAYS + 1) * 86_400_000);
    await db.update(feedback).set({ createdAt: old });
    await call(t, me, "POST", "/v1/feedback", body({ kind: "idea", text: "새것" }));
    const rows = await db.select().from(feedback).where(eq(feedback.userId, me.userId));
    expect(rows.map((x) => x.kind)).toEqual(["idea"]);
  });
});
