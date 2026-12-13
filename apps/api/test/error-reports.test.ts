import { ERROR_REPORT_DAILY_MAX, ERROR_REPORT_RETENTION_DAYS } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { errorReports } from "../src/db/schema";
import { listErrorReports, markFixed } from "../src/services/error-reports";
import { addMember, newApp, newSpace } from "./app-helpers";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

/**
 * Ourkit에 오류 알리기(설계 usage-logging 12장):
 * 로그인한 공간 멤버만 보내고, 하루 한도가 있고, 운영자가 고치면 다음 방문 때 한 번 알려 드리고,
 * 탈퇴하거나 90일이 지나면 지움.
 */
const HTML = "<!doctype html><html><head><title>저녁 투표</title></head><body>투표</body></html>";
const body = (spaceId: string, extra: Record<string, unknown> = {}) => ({
  where: "preview",
  spaceId,
  issues: ["no_save"],
  errors: [{ kind: "error", message: "TypeError: Cannot read properties of null" }],
  idea: "우리 가족 저녁 메뉴 투표",
  html: HTML,
  platform: "web",
  appVer: "abc1234",
  ...extra,
});

describe.each(["cookie", "bearer"] as AuthMode[])("오류 알리기 (%s)", (mode) => {
  it("멤버가 보내면 저장하고 운영자에게 짧게 알림(코드는 싣지 않음)", async () => {
    const alerts: string[] = [];
    const t = createTestApp({ deps: { opsAlert: { send: async (x) => void alerts.push(x) } } });
    const me = await login(t, "민지", mode);
    const spaceId = await newSpace(t, me);
    const r = await call(t, me, "POST", "/v1/error-reports", body(spaceId));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();

    const [row] = await db.select().from(errorReports);
    expect(row).toMatchObject({
      id: r.body.id,
      userId: me.userId,
      spaceId,
      appId: null,
      where: "preview",
      issues: ["no_save"],
      idea: "우리 가족 저녁 메뉴 투표",
      html: HTML,
      platform: "web",
      fixedAt: null,
    });
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toContain("오류 알림(preview)");
    expect(alerts[0]).toContain("TypeError");
    expect(alerts[0]).toContain(r.body.id);
    expect(alerts[0]).not.toContain("<!doctype");
  });

  it("공간 멤버가 아니면 404, 로그인 안 하면 401, 형식이 틀리면 400", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const other = await login(t, "해린", mode);
    const spaceId = await newSpace(t, me);
    expect((await call(t, other, "POST", "/v1/error-reports", body(spaceId))).status).toBe(404);
    expect(
      (await call(t, null, "POST", "/v1/error-reports", body(spaceId), { origin: WEB })).status,
    ).toBe(401);
    expect(
      (await call(t, me, "POST", "/v1/error-reports", body(spaceId, { where: "x" }))).status,
    ).toBe(400);
    expect(
      (await call(t, me, "POST", "/v1/error-reports", body(spaceId, { html: "" }))).status,
    ).toBe(400);
    expect(await db.select().from(errorReports)).toHaveLength(0);
  });

  it("잘 안 되나요?(ask): 종류만 골라 코드 없이도 보내고, 보낸 사람만 한 줄 덧붙임", async () => {
    const alerts: string[] = [];
    const t = createTestApp({ deps: { opsAlert: { send: async (x) => void alerts.push(x) } } });
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const spaceId = await newSpace(t, me);
    await addMember(t, me, spaceId, friend);
    const ask = {
      where: "ask",
      category: "flow",
      step: "ai",
      spaceId,
      idea: "가족 퀴즈",
      platform: "android",
      appVer: "abc1234",
    };
    const r = await call(t, me, "POST", "/v1/error-reports", ask);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    await t.settle();
    const [row] = await db.select().from(errorReports);
    expect(row).toMatchObject({
      where: "ask",
      category: "flow",
      step: "ai",
      html: null,
      comment: null,
    });
    expect(alerts[0]).toContain("오류 알림(ask·ai) · 코드 없음");
    expect(alerts[0]).toContain("사용성");

    // 종류를 안 고르거나 모르는 종류면 400, ask 가 아니면 코드가 있어야 함
    const bad = (x: Record<string, unknown>) => call(t, me, "POST", "/v1/error-reports", x);
    expect((await bad({ ...ask, category: undefined })).status).toBe(400);
    expect((await bad({ ...ask, category: "nope" })).status).toBe(400);
    expect((await bad({ ...ask, where: "check" })).status).toBe(400);

    const id = r.body.id as string;
    const comment = (who: typeof me, text: string, to = id) =>
      call(t, who, "POST", `/v1/me/error-reports/${to}/comment`, { text });
    expect((await comment(friend, "남의 것")).status).toBe(404);
    expect((await comment(me, "   ")).status).toBe(400);
    expect((await comment(me, "x", "nope")).status).toBe(404);
    expect((await comment(me, "  ② 다음에 뭘 할지 모르겠어요  ")).status).toBe(200);
    await t.settle();
    const [after] = await db.select().from(errorReports);
    expect(after?.comment).toBe("② 다음에 뭘 할지 모르겠어요");
    expect(alerts.at(-1)).toContain("덧붙임");

    expect((await listErrorReports(db))[0]).toMatchObject({
      category: "flow",
      comment: "② 다음에 뭘 할지 모르겠어요",
      htmlBytes: 0,
    });
  });

  it("앱 id 는 같은 공간의 앱일 때만 남김", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const spaceId = await newSpace(t, me);
    const otherSpace = await newSpace(t, me, "다른 공간");
    const app = await newApp(t, me, spaceId);
    const elsewhere = await newApp(t, me, otherSpace);
    await call(t, me, "POST", "/v1/error-reports", body(spaceId, { appId: app }));
    await call(t, me, "POST", "/v1/error-reports", body(spaceId, { appId: elsewhere }));
    const rows = await db.select().from(errorReports).orderBy(errorReports.createdAt);
    expect(rows.map((x) => x.appId)).toEqual([app, null]);
  });

  it("하루 한도를 넘으면 429, 하루 지나면 다시", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const spaceId = await newSpace(t, me);
    for (let i = 0; i < ERROR_REPORT_DAILY_MAX; i++) {
      expect((await call(t, me, "POST", "/v1/error-reports", body(spaceId))).status).toBe(201);
    }
    const over = await call(t, me, "POST", "/v1/error-reports", body(spaceId));
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe("rate_limited");
    t.clock.advanceDays(1);
    expect((await call(t, me, "POST", "/v1/error-reports", body(spaceId))).status).toBe(201);
  });

  it("고치면 보낸 사람에게만 한 번 알려 드림", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const spaceId = await newSpace(t, me);
    await addMember(t, me, spaceId, friend);
    const a = (await call(t, me, "POST", "/v1/error-reports", body(spaceId))).body.id as string;
    await call(t, me, "POST", "/v1/error-reports", body(spaceId, { where: "check" }));

    const fixed = () => call(t, me, "GET", "/v1/me/error-reports/fixed");
    expect((await fixed()).body).toEqual({ items: [] });

    expect(await markFixed(db, a, "  저장이 안 되던 문제를 고쳤어요  ", t.clock.now())).toBe(true);
    const r = await fixed();
    expect(r.body.items).toEqual([
      {
        id: a,
        where: "preview",
        createdAt: expect.any(String),
        fixedAt: expect.any(String),
        note: "저장이 안 되던 문제를 고쳤어요",
      },
    ]);
    // 다른 사람에게는 보이지 않고, 다른 사람이 봤다고 할 수도 없음
    expect((await call(t, friend, "GET", "/v1/me/error-reports/fixed")).body.items).toEqual([]);
    expect((await call(t, friend, "POST", `/v1/me/error-reports/${a}/seen`, {})).status).toBe(404);
    expect((await call(t, me, "POST", "/v1/me/error-reports/nope/seen", {})).status).toBe(404);

    expect((await call(t, me, "POST", `/v1/me/error-reports/${a}/seen`, {})).status).toBe(200);
    expect((await fixed()).body.items).toEqual([]);

    // 운영자 목록: 기본은 아직 고치지 않은 것만
    expect((await listErrorReports(db)).map((x) => x.where)).toEqual(["check"]);
    expect(await listErrorReports(db, { all: true })).toHaveLength(2);
  });

  it("탈퇴하면 지우고, 90일 지난 것은 새로 받을 때 지움", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const spaceId = await newSpace(t, me);
    await addMember(t, me, spaceId, friend);
    await call(t, friend, "POST", "/v1/error-reports", body(spaceId));
    await call(t, me, "POST", "/v1/error-reports", body(spaceId));
    expect((await call(t, friend, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    const left = await db.select().from(errorReports);
    expect(left.map((x) => x.userId)).toEqual([me.userId]);

    // 시계를 90일 넘기면 로그인이 만료되므로, 받은 때를 과거로 옮깁니다.
    const old = new Date(t.clock.now().getTime() - (ERROR_REPORT_RETENTION_DAYS + 1) * 86_400_000);
    await db.update(errorReports).set({ createdAt: old });
    const r = await call(t, me, "POST", "/v1/error-reports", body(spaceId, { where: "upload" }));
    expect(r.status).toBe(201);
    const rows = await db.select().from(errorReports).where(eq(errorReports.userId, me.userId));
    expect(rows.map((x) => x.where)).toEqual(["upload"]);
  });
});
