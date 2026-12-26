import { asc, eq } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deploys, errorGroups, incidents, observeRuns, requestStats } from "../src/db/schema";
import type { Release } from "../src/lib/release";
import {
  RULES,
  claimDetectRun,
  createRequestStats,
  detectIncidents,
  errorShape,
  normalizeMessage,
  noteDeploy,
  purgeObservability,
  recordError,
  topFrame,
  writeRequestStats,
} from "../src/services/incidents";
import type { Database } from "../src/types";
import { createTestApp, db } from "./helpers";

/** 장애 감지 1단계(docs/incident-pipeline-design.md 5·6장) */

const MIN = 60_000;
const T0 = new Date("2026-12-26T03:00:00Z");
const at = (min: number) => new Date(T0.getTime() + min * MIN);
const REL: Release = { sha: "abc1234", versionId: "ver-2" };

afterEach(() => vi.restoreAllMocks());

describe("오류 지문", () => {
  it("메시지에서 따옴표 안·숫자·uuid·긴 토큰을 지움", () => {
    expect(
      normalizeMessage(
        `record "민지의 비밀" not found for 3f2a9c1e-1b2c-4d5e-8f90-a1b2c3d4e5f6 token AbCdEfGhIjKlMnOpQrStUv 42`,
      ),
    ).toBe(`record "…" not found for <id> token <tok> #`);
  });

  it("같은 오류는 값이 달라도 같은 지문, 라우트·종류가 다르면 다른 지문", () => {
    const a = errorShape("api", new TypeError("x is undefined at 12"), "/v1/apps/:appId");
    const b = errorShape("api", new TypeError("x is undefined at 99"), "/v1/apps/:appId");
    const c = errorShape("api", new TypeError("x is undefined at 12"), "/v1/spaces");
    const d = errorShape("api", new RangeError("x is undefined at 12"), "/v1/apps/:appId");
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).not.toBe(c.fingerprint);
    expect(a.fingerprint).not.toBe(d.fingerprint);
    expect(a.fingerprint).toMatch(/^[0-9a-f]{16}$/);
  });

  it("스택 맨 위 함수: 프레임워크·node_modules·이름 없는 프레임은 건너뜀", () => {
    const stack = [
      "TypeError: boom",
      "    at new Promise (<anonymous>)",
      "    at /app/node_modules/hono/dist/compose.js:22:17",
      "    at dispatch (/app/node_modules/hono/dist/compose.js:30:5)",
      "    at async listRecords (index.js:1200:9)",
      "    at async Object.<anonymous> (index.js:10:1)",
    ].join("\n");
    expect(topFrame(stack)).toBe("listRecords");
    expect(topFrame(undefined)).toBeNull();
  });

  it("묶음: 처음·마지막 버전과 건수", async () => {
    const e = errorShape("api", new Error("boom 1"), "/v1/x");
    await recordError(db, e, { sha: "old0001", versionId: "v1" }, at(0));
    await recordError(db, e, REL, at(2));
    const [g] = await db.select().from(errorGroups);
    expect(g).toMatchObject({
      count: 2,
      firstRelease: "old0001",
      lastRelease: "abc1234",
      message: "boom #",
    });
    expect(g?.lastSeenAt).toEqual(at(2));
  });
});

describe("요청 지표", () => {
  it("분 단위로 모았다가 지난 분만 꺼냄, DB 에는 더해서 씀", async () => {
    const s = createRequestStats();
    s.add(at(0), "/v1/a", "r", 200, 10);
    s.add(at(0.5), "/v1/a", "r", 500, 2000);
    s.add(at(0.7), "/v1/a", "r", 429, 5);
    expect(s.takeDue(at(0.9))).toEqual([]);
    s.add(at(1.1), "/v1/a", "r", 200, 1);
    const due = s.takeDue(at(1.2));
    expect(due).toEqual([
      {
        minute: T0.getTime(),
        route: "/v1/a",
        release: "r",
        total: 3,
        s4xx: 1,
        s5xx: 1,
        s429: 1,
        slow: 1,
        msSum: 2015,
      },
    ]);
    expect(s.size).toBe(1);

    await writeRequestStats(db, due);
    await writeRequestStats(db, due); // 다른 isolate 가 같은 분을 또 씀 → 더함
    const [row] = await db.select().from(requestStats);
    expect(row).toMatchObject({ total: 6, s5xx: 2, msSum: 4030 });
  });

  it("앱에 켜면: /v1 요청을 라우트 틀로 세고, 처음 요청에서 배포를 남김. 꺼 두면 아무것도 안 씀", async () => {
    const t = createTestApp({ deps: { observe: true, release: REL } });
    await t.app.request("/v1/templates");
    await t.app.request("/v1/templates/balance-game");
    await t.app.request("/v1/nope");
    t.clock.advanceMs(MIN);
    await t.app.request("/v1/templates");
    await t.settle();

    const rows = await db.select().from(requestStats).orderBy(asc(requestStats.route));
    expect(rows.map((r) => [r.route, r.total, r.s4xx])).toEqual([
      ["(none)", 1, 1],
      ["/v1/templates", 1, 0],
      ["/v1/templates/:id", 1, 0],
    ]);
    expect(await db.select().from(deploys)).toMatchObject([{ versionId: "ver-2", sha: "abc1234" }]);
    expect(await db.select().from(observeRuns)).toHaveLength(1);

    await db.delete(requestStats);
    const off = createTestApp({ deps: { release: REL } });
    await off.app.request("/v1/templates");
    off.clock.advanceMs(MIN);
    await off.app.request("/v1/templates");
    await off.settle();
    expect(await db.select().from(requestStats)).toEqual([]);
  });

  it("처리되지 않은 오류를 지문으로 묶어 남기고, 로그에 지문을 함께 씀", async () => {
    const logs: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((x) => void logs.push(x));
    // /v1/templates 는 DB 를 쓰므로, 요청 DB 만 망가뜨리고 기록용 DB 는 그대로 둡니다.
    let n = 0;
    const real = createTestApp().app;
    void real;
    const broken: Database = {
      open: () => {
        n++;
        if (n === 1) {
          return {
            db: new Proxy({} as never, {
              get() {
                throw new Error("relation 12 missing");
              },
            }),
            close: async () => {},
          };
        }
        return { db, close: async () => {} };
      },
    };
    const t = createTestApp({ deps: { observe: true, release: REL, database: broken } });
    const r = await t.app.request("/v1/templates");
    expect(r.status).toBe(500);
    await t.settle();
    const groups = await db.select().from(errorGroups);
    expect(groups).toMatchObject([
      { where: "api", route: "/v1/templates", message: "relation # missing", count: 1 },
    ]);
    expect(logs).toContainEqual(
      expect.objectContaining({ release: "abc1234", fingerprint: groups[0]?.fingerprint }),
    );
  });
});

describe("판정", () => {
  async function errors(n: number, msg: string, release: Release, startMin: number) {
    const e = errorShape("api", new Error(msg), "/v1/apps/:appId");
    for (let i = 0; i < n; i++) await recordError(db, e, release, at(startMin + i * 0.1));
    return e;
  }

  it("배포 뒤 한 시간 안에 처음 난 오류가 3건 → 심각도 높음으로 열림. 2건이면 아직", async () => {
    await noteDeploy(db, REL, at(0));
    const e = await errors(2, "boom", REL, 10);
    expect((await detectIncidents(db, at(11))).opened).toEqual([]);
    await recordError(db, e, REL, at(11));
    const r = await detectIncidents(db, at(12));
    expect(r.opened).toEqual([`error:${e.fingerprint}`]);
    const [inc] = await db.select().from(incidents);
    expect(inc).toMatchObject({
      rule: "deploy_new_error",
      severity: "high",
      status: "open",
      hits: 1,
      notifiedAt: null,
    });
    expect(inc?.title).toContain("배포 뒤 새 오류: Error: boom (/v1/apps/:appId)");
    expect(inc?.detail).toMatchObject({ firstRelease: "abc1234", count: 3 });
  });

  it("배포한 지 오래된 버전의 새 오류는 중간", async () => {
    await noteDeploy(db, REL, at(-24 * 60));
    await errors(3, "late", REL, 0);
    await detectIncidents(db, at(1));
    const [inc] = await db.select().from(incidents);
    expect(inc).toMatchObject({ rule: "new_error", severity: "medium" });
  });

  it("같은 오류가 계속 나면 새로 열지 않고 이어 붙임 → 30분 잠잠하면 해결 → 7일 안에 또 나면 다시 엶", async () => {
    await noteDeploy(db, REL, at(0));
    const e = await errors(3, "boom", REL, 1);
    await detectIncidents(db, at(5));
    await recordError(db, e, REL, at(8));
    const r2 = await detectIncidents(db, at(10));
    expect(r2).toMatchObject({ opened: [], updated: [`error:${e.fingerprint}`] });
    expect(await db.select().from(incidents)).toHaveLength(1);

    const r3 = await detectIncidents(db, at(8 + RULES.resolveAfterMin + 1));
    expect(r3.resolved).toBe(1);
    const [resolved] = await db.select().from(incidents);
    expect(resolved?.status).toBe("resolved");

    await recordError(db, e, REL, at(3 * 24 * 60));
    const r4 = await detectIncidents(db, at(3 * 24 * 60 + 1));
    expect(r4.reopened).toEqual([`error:${e.fingerprint}`]);
    const rows = await db.select().from(incidents);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "open", reopened: 1, resolvedAt: null });
  });

  it("오류율: 최근 5분 요청 50건 이상에서 5xx 2% 넘으면 열림. 요청이 적으면 비율이 높아도 안 엶", async () => {
    const bucket = (min: number, total: number, s5xx: number, route = "/v1/a") => ({
      minute: at(min).getTime(),
      route,
      release: "abc1234",
      total,
      s4xx: 0,
      s5xx,
      s429: 0,
      slow: 0,
      msSum: 0,
    });
    await writeRequestStats(db, [bucket(0, 10, 5)]);
    expect((await detectIncidents(db, at(2))).opened).toEqual([]);

    await writeRequestStats(db, [bucket(1, 30, 1), bucket(2, 20, 0, "/v1/b")]);
    const r = await detectIncidents(db, at(3));
    expect(r.opened).toEqual(["error_rate"]);
    const [inc] = await db.select().from(incidents).where(eq(incidents.key, "error_rate"));
    expect(inc?.title).toBe("오류율 급증: 최근 5분 5xx 10% (6/60)");
    expect(inc?.detail).toMatchObject({ total: 60, s5xx: 6, top: [{ route: "/v1/a", s5xx: 6 }] });

    // 창이 지나면(요청이 없어도) 30분 뒤 해결
    const later = await detectIncidents(db, at(3 + RULES.resolveAfterMin + 1));
    expect(later.resolved).toBe(1);
  });

  it("판정 차례: 5분에 한 곳만", async () => {
    expect(await claimDetectRun(db, at(0))).toBe(true);
    expect(await claimDetectRun(db, at(1))).toBe(false);
    expect(await claimDetectRun(db, at(4.9))).toBe(false);
    expect(await claimDetectRun(db, at(5.1))).toBe(true);
    const both = await Promise.all([claimDetectRun(db, at(11)), claimDetectRun(db, at(11))]);
    expect(both.filter(Boolean)).toHaveLength(1);
  });

  it("정리: 지표 14일, 오류 묶음 90일, 해결된 장애 180일", async () => {
    const now = at(200 * 24 * 60);
    const days = (d: number) => new Date(now.getTime() - d * 24 * 60 * MIN);
    await db.insert(requestStats).values([
      {
        minute: days(15),
        route: "a",
        release: "r",
        total: 1,
        s4xx: 0,
        s5xx: 0,
        s429: 0,
        slow: 0,
        msSum: 1,
      },
      {
        minute: days(13),
        route: "a",
        release: "r",
        total: 1,
        s4xx: 0,
        s5xx: 0,
        s429: 0,
        slow: 0,
        msSum: 1,
      },
    ]);
    await recordError(db, errorShape("api", new Error("old"), null), REL, days(91));
    await recordError(db, errorShape("api", new Error("new"), null), REL, days(10));
    await db.insert(incidents).values([
      {
        key: "a",
        rule: "x",
        severity: "medium",
        status: "resolved",
        title: "a",
        detail: {},
        firstAt: days(190),
        lastAt: days(190),
        resolvedAt: days(185),
        hits: 1,
      },
      {
        key: "b",
        rule: "x",
        severity: "medium",
        status: "open",
        title: "b",
        detail: {},
        firstAt: days(190),
        lastAt: days(190),
        hits: 1,
      },
    ]);
    expect(await purgeObservability(db, now)).toEqual({
      requestStats: 1,
      errorGroups: 1,
      incidents: 1,
      deploys: 0,
    });
  });
});
