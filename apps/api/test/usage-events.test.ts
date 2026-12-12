import { EVENT_RETENTION_DAYS } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { events } from "../src/db/schema";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

/**
 * 사용 기록(2-1, 설계 docs/usage-logging-design.md):
 * 정해 둔 이름·속성만 받고, 1KB 넘는 기록·목록 밖 기록은 버리고, 탈퇴하면 지우고, 90일 지난 것은 정리.
 */
const anon = { origin: WEB };
const batch = (events: unknown[], visitId = "visit_abc123") => ({
  visitId,
  platform: "web",
  appVer: "1.2.0",
  events,
});
const rows = () => db.select().from(events).orderBy(events.id);

describe.each(["cookie", "bearer"] as AuthMode[])("사용 기록 (%s)", (mode) => {
  it("로그인하면 사용자 id 를 붙이고, 목록 밖 이름·속성은 그 기록만 버림", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const r = await call(
      t,
      me,
      "POST",
      "/v1/events",
      batch([
        { name: "screen_view", props: { screen: "home" } },
        { name: "make_step", props: { step: 2 }, ago: 5000, spaceKind: "couple" },
        { name: "tpl_open", props: {}, template: "dday" },
        { name: "unknown_event", props: {} },
        { name: "make_step", props: { step: 2, idea: "우리 둘만의 비밀 글" } },
        { name: "screen_view", props: { screen: "우리 둘만의 비밀" } },
      ]),
    );
    expect(r.status, JSON.stringify(r.body)).toBe(202);
    expect(r.body).toEqual({ accepted: 3, dropped: 3 });

    const saved = await rows();
    expect(saved.map((e) => e.name)).toEqual(["screen_view", "make_step", "tpl_open"]);
    expect(saved[0]).toMatchObject({
      props: { screen: "home" },
      visitId: "visit_abc123",
      platform: "web",
      appVer: "1.2.0",
      spaceKind: null,
      template: null,
    });
    expect(saved[0]?.userId).toBe(me.userId);
    expect(saved[1]?.spaceKind).toBe("couple");
    expect(saved[2]?.template).toBe("dday");
    // 시각은 서버 시계 - ago
    const [first, second] = saved.map((e) => e.at.getTime());
    expect((first ?? 0) - (second ?? 0)).toBeGreaterThanOrEqual(5000);
    expect(JSON.stringify(saved)).not.toContain("비밀");
  });

  it("탈퇴하면 그 사람 기록이 지워짐(다른 사람·로그인 전 기록은 남음)", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", mode);
    const other = await login(t, "준호", mode);
    const one = [{ name: "space_create_start", props: {} }];
    await call(t, me, "POST", "/v1/events", batch(one));
    await call(t, other, "POST", "/v1/events", batch(one));
    await call(t, null, "POST", "/v1/events", batch(one), anon);
    expect(await rows()).toHaveLength(3);

    expect((await call(t, me, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    const left = await rows();
    expect(left).toHaveLength(2);
    expect(left.some((e) => e.userId === me.userId)).toBe(false);
  });
});

describe("사용 기록", () => {
  it("로그인하지 않아도 받음(사용자 id 없음), 다른 출처는 403", async () => {
    const t = createTestApp();
    const one = [{ name: "invite_open", props: { logged_in: false } }];
    const r = await call(t, null, "POST", "/v1/events", batch(one), anon);
    expect(r.status).toBe(202);
    expect((await rows())[0]?.userId).toBeNull();
    const evil = await call(t, null, "POST", "/v1/events", batch(one), {
      origin: "https://evil.example",
    });
    expect(evil.status).toBe(403);
  });

  it("sendBeacon 처럼 text/plain 으로 보내도 받음", async () => {
    const t = createTestApp();
    const res = await t.app.request("/v1/events", {
      method: "POST",
      headers: { "content-type": "text/plain;charset=UTF-8", origin: WEB },
      body: JSON.stringify(
        batch([{ name: "screen_leave", props: { screen: "make", ms: 1200, how: "close" } }]),
      ),
    });
    expect(res.status).toBe(202);
    expect(await rows()).toHaveLength(1);
  });

  it("묶음 형식이 틀리면 400, 50개 넘으면 400, 속성 1KB 넘는 기록은 버림", async () => {
    const t = createTestApp();
    const post = (body: unknown) => call(t, null, "POST", "/v1/events", body, anon);
    expect((await post({ events: [] })).status).toBe(400);
    expect((await post(batch([{ name: "space_create_start", props: {} }], "x"))).status).toBe(400);
    expect(
      (await post(batch(Array.from({ length: 51 }, () => ({ name: "space_create_start" })))))
        .status,
    ).toBe(400);

    // 목록 안의 속성이라도 합쳐서 1KB 를 넘으면 버림
    const issues = Array.from({ length: 20 }, (_, i) => `issue_${i}_`.padEnd(40, "x"));
    const big = await post(
      batch([
        {
          name: "make_exit",
          props: {
            last_step: 3,
            last_issues: issues,
            last_error_sig: "가".repeat(80),
            ms: 1,
            had_code: true,
          },
        },
        { name: "make_check", props: { result: "ok", issues: ["no_title"] } },
      ]),
    );
    expect(big.body).toEqual({ accepted: 1, dropped: 1 });
  });

  it("오류 서명은 서버에서도 따옴표 안 글자·숫자를 지움", async () => {
    const t = createTestApp();
    await call(
      t,
      null,
      "POST",
      "/v1/events",
      batch([
        {
          name: "make_preview_error",
          props: { kind: "error", sig: "Cannot read 'kimchi' of undefined at 12" },
        },
      ]),
      anon,
    );
    expect((await rows())[0]?.props).toEqual({
      kind: "error",
      sig: "Cannot read '…' of undefined at #",
    });
  });

  it("90일 지난 기록은 새 기록을 넣을 때 지움", async () => {
    const t = createTestApp();
    const one = [{ name: "space_create_start", props: {} }];
    await call(t, null, "POST", "/v1/events", batch(one), anon);
    t.clock.advanceDays(EVENT_RETENTION_DAYS - 1);
    await call(t, null, "POST", "/v1/events", batch(one), anon);
    expect(await rows()).toHaveLength(2);
    t.clock.advanceDays(2);
    await call(t, null, "POST", "/v1/events", batch(one), anon);
    expect(await rows()).toHaveLength(2);
  });

  it("방문 하나가 너무 자주 보내면 조용히 버림(202)", async () => {
    const t = createTestApp();
    const one = [{ name: "space_create_start", props: {} }];
    let last = { status: 0, body: null as unknown };
    for (let i = 0; i < 61; i++) {
      last = await call(t, null, "POST", "/v1/events", batch(one, "visit_flood"), anon);
    }
    expect(last).toMatchObject({ status: 202, body: { accepted: 0, dropped: 1 } });
    const saved = await db.select().from(events).where(eq(events.visitId, "visit_flood"));
    expect(saved).toHaveLength(60);
  });
});
