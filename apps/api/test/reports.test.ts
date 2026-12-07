import { REPORT_BLOCK_THRESHOLD } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { appReports } from "../src/db/schema";
import type { LiveTarget } from "../src/lib/live";
import { noLiveHub } from "../src/lib/live";
import { discordWebhook } from "../src/lib/ops-alert";
import { blockLink, listReports, unblockLink } from "../src/services/reports";
import { type Guest, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

/**
 * 공개 링크 신고(4-1, Apple 1.2, 결정 2026-12-07).
 * 서로 다른 신고자 3명이면 링크를 잠시 닫고(공간 안의 앱·기록은 그대로), 운영자가 확인해야 다시 열림.
 */
const IP = "x-test-ip";

function setup() {
  const alerts: string[] = [];
  const disconnects: { appId: string; target?: LiveTarget }[] = [];
  const t = createTestApp({
    env: { TRUST_PROXY_HEADER: IP },
    deps: {
      opsAlert: { send: async (text) => void alerts.push(text) },
      live: {
        ...noLiveHub,
        disconnect: async (appId, target) => void disconnects.push({ appId, target }),
      },
    },
  });
  return { t, alerts, disconnects };
}

type T = ReturnType<typeof setup>["t"];

/** 신고. ip 를 바꿔 같은 IP 빈도 제한과 상관없이 보냅니다. */
function report(
  t: T,
  token: string,
  who: Guest | Record<string, string> | null,
  ip: string,
  body: unknown = { reason: "spam" },
) {
  const headers: Record<string, string> =
    who === null ? { origin: WEB } : "secret" in who ? (who as Guest).headers : who;
  return gcall(t, { ...headers, [IP]: ip }, "POST", `/v1/l/${token}/report`, body);
}

async function linkedApp(t: T, mode: AuthMode, title = "공개 앱") {
  const owner = await login(t, "민지", mode);
  const spaceId = await newSpace(t, owner);
  const appId = await newApp(t, owner, spaceId, "message", { title });
  const token = await openLink(t, owner, appId);
  return { owner, spaceId, appId, token };
}

const reportRows = (appId: string) =>
  db.select().from(appReports).where(eq(appReports.appId, appId));

describe.each(["cookie", "bearer"] as const)("공개 링크 신고 (%s)", (mode) => {
  it("서로 다른 참여자 3명이 신고하면 링크가 닫히고, 공간 멤버는 그대로 씀", async () => {
    const { t, alerts, disconnects } = setup();
    const { owner, appId, token } = await linkedApp(t, mode);
    const guests = [
      await joinLink(t, mode, token),
      await joinLink(t, mode, token),
      await joinLink(t, mode, token),
    ];

    for (const [i, g] of guests.entries()) {
      const r = await report(t, token, g, `10.0.0.${i}`, { reason: "abuse", detail: "욕설" });
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      // 마지막 신고 전까지는 열려 있음
      const info = await gcall(t, guests[0] as Guest, "GET", `/v1/l/${token}`);
      expect(info.status).toBe(i < REPORT_BLOCK_THRESHOLD - 1 ? 200 : 403);
    }

    // 링크로는 보기·참여·쓰기·미리보기 모두 막힘
    const g = guests[0] as Guest;
    const blocked = await gcall(t, g, "GET", `/v1/l/${token}`);
    expect(blocked.body.error.code).toBe("link_blocked");
    expect((await call(t, null, "POST", `/v1/l/${token}/join`, {}, { origin: WEB })).status).toBe(
      403,
    );
    expect(
      (await gcall(t, g, "POST", `/v1/l/${token}/data/collections/messages`, { data: {} })).status,
    ).toBe(403);
    expect((await call(t, null, "GET", `/v1/public/l/${token}/preview`)).status).toBe(403);
    expect(disconnects).toContainEqual({ appId, target: { kind: "link" } });

    // 공간 멤버는 앱을 그대로 씀
    expect((await call(t, owner, "GET", `/v1/apps/${appId}`)).status).toBe(200);
    expect(
      (await call(t, owner, "GET", `/v1/apps/${appId}/data/collections/messages`)).status,
    ).toBe(200);

    // 만든 사람에게는 닫혔다고 보이고, 다시 켤 수 없음(재발급해도 닫힌 그대로)
    const s = await call(t, owner, "GET", `/v1/apps/${appId}/link`);
    expect(s.body.blocked).toBe(true);
    expect((await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { enabled: true })).status).toBe(
      403,
    );
    const rotated = await call(t, owner, "POST", `/v1/apps/${appId}/link/rotate`, {});
    expect(rotated.body.blocked).toBe(true);
    expect((await call(t, null, "GET", `/v1/l/${rotated.body.token}`)).status).toBe(403);

    // 운영자 알림: 신고마다 한 번, 마지막에는 닫았다는 말
    expect(alerts).toHaveLength(3);
    expect(alerts[2]).toContain("공개 앱");
    expect(alerts[2]).toContain("괴롭힘·혐오");
    expect(alerts[2]).toContain("욕설");
    expect(alerts[2]).toContain(appId);
    expect(alerts[2]).toContain("자동으로 닫았어요");
    expect(alerts[0]).not.toContain("자동으로 닫았어요");
  });

  it("같은 사람의 신고는 한 번으로 세고, 익명 신고는 남기되 닫기 수에 넣지 않음", async () => {
    const { t, alerts } = setup();
    const { appId, token } = await linkedApp(t, mode);
    const g = await joinLink(t, mode, token);
    for (const ip of ["10.0.1.1", "10.0.1.2", "10.0.1.3"]) {
      expect((await report(t, token, g, ip)).status).toBe(200);
    }
    for (const ip of ["10.0.2.1", "10.0.2.2", "10.0.2.3"]) {
      expect((await report(t, token, null, ip)).status).toBe(200);
    }
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(200);
    const rows = await reportRows(appId);
    expect(rows.filter((r) => r.reporterKind === "participant")).toHaveLength(1);
    expect(rows.filter((r) => r.reporterKind === "anon")).toHaveLength(3);
    // 중복은 알림도 한 번
    expect(alerts).toHaveLength(4);
  });

  it("로그인한 사용자는 참여하지 않아도 사용자로 셈", async () => {
    const { t } = setup();
    const { appId, token } = await linkedApp(t, mode);
    const a = await login(t, "하니", mode);
    const b = await login(t, "준호", mode);
    const g = await joinLink(t, mode, token);
    expect((await report(t, token, a.headers, "10.0.3.1")).status).toBe(200);
    expect((await report(t, token, a.headers, "10.0.3.2")).status).toBe(200); // 중복
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(200);
    expect((await report(t, token, b.headers, "10.0.3.3")).status).toBe(200);
    expect((await report(t, token, g, "10.0.3.4")).status).toBe(200);
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(403);
    const rows = await reportRows(appId);
    expect(rows.map((r) => r.reporterKind).sort()).toEqual(["participant", "user", "user"]);
    expect(rows.find((r) => r.reporterKind === "user")?.reporterId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("다른 앱 링크에는 영향 없음", async () => {
    const { t } = setup();
    const { owner, spaceId, token } = await linkedApp(t, mode);
    const other = await newApp(t, owner, spaceId, "message", { title: "다른 앱" });
    const otherToken = await openLink(t, owner, other);
    for (let i = 0; i < 3; i++) {
      const g = await joinLink(t, mode, token);
      expect((await report(t, token, g, `10.0.4.${i}`)).status).toBe(200);
    }
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(403);
    expect((await call(t, null, "GET", `/v1/l/${otherToken}`)).status).toBe(200);
    expect((await reportRows(other)).length).toBe(0);
  });

  it("같은 링크·같은 IP 는 1분에 3번까지, 형식이 틀리면 400, 없는 링크는 404", async () => {
    const { t } = setup();
    const { token } = await linkedApp(t, mode);
    for (let i = 0; i < 3; i++) {
      expect((await report(t, token, null, "10.0.5.1")).status).toBe(200);
    }
    expect((await report(t, token, null, "10.0.5.1")).status).toBe(429);
    expect((await report(t, token, null, "10.0.5.2", { reason: "nope" })).status).toBe(400);
    expect(
      (await report(t, token, null, "10.0.5.3", { reason: "other", detail: "가".repeat(501) }))
        .status,
    ).toBe(400);
    expect((await report(t, "A".repeat(22), null, "10.0.5.4")).status).toBe(404);
  });

  it("운영자가 다시 열면 새 신고부터 다시 셈, 바로 닫기도 됨", async () => {
    const { t } = setup();
    const { owner, appId, token } = await linkedApp(t, mode);
    const guests: Guest[] = [];
    for (let i = 0; i < 3; i++) {
      const g = await joinLink(t, mode, token);
      guests.push(g);
      expect((await report(t, token, g, `10.0.6.${i}`)).status).toBe(200);
    }
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(403);
    expect(await unblockLink(db, appId, t.clock.now())).toBe(true);
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(200);
    expect((await call(t, owner, "GET", `/v1/apps/${appId}/link`)).body).toMatchObject({
      enabled: true,
      blocked: false,
    });

    // 확인한 뒤로는 새로 3명이 모여야 닫힘(같은 사람도 다시 신고할 수 있음)
    t.clock.advanceMs(60_000);
    for (const [i, g] of guests.slice(0, 2).entries()) {
      expect((await report(t, token, g, `10.0.7.${i}`)).status).toBe(200);
    }
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(200);
    expect((await report(t, token, guests[2] as Guest, "10.0.7.9")).status).toBe(200);
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(403);
    expect((await listReports(db, { appId })).length).toBe(6);

    // 운영자 명령으로 바로 닫기·열기
    expect(await unblockLink(db, appId, t.clock.now())).toBe(true);
    expect(await blockLink(db, appId, t.clock.now())).toBe(true);
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(403);
    expect(await blockLink(db, "00000000-0000-4000-8000-000000000000", t.clock.now())).toBe(false);
  });
});

describe("운영자 알림(디스코드 웹훅)", () => {
  it("아무도 부르지 않고(@everyone 무시) 2000자로 자르며, 실패해도 던지지 않음", async () => {
    const fetchFn = vi.fn(async () => new Response(null, { status: 204 }));
    await discordWebhook("https://example.invalid/hook", fetchFn).send(
      `@everyone ${"가".repeat(3000)}`,
    );
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.invalid/hook");
    const body = JSON.parse(String(init.body));
    expect(body.allowed_mentions).toEqual({ parse: [] });
    expect(body.content.length).toBe(2000);

    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(discordWebhook("https://x.invalid", failing).send("hi")).resolves.toBeUndefined();
    warn.mockRestore();
  });
});
