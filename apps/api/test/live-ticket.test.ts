import { LIVE_TICKET_TTL_MS } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { apps, tickets } from "../src/db/schema";
import type { LiveHub, LivePeer } from "../src/lib/live";
import { noLiveHub } from "../src/lib/live";
import { blockLink } from "../src/services/reports";
import { addMember, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

/**
 * 실시간 1회용 표(4-1, 설계 stage4 2장): 앱 WebView 는 WebSocket 에 헤더를 못 붙이므로
 * POST …/live-ticket 으로 60초 표를 받아 `…/live?ticket=` 으로 붙습니다.
 * 표는 해시로만 저장, 한 번 쓰면 끝, 만료·다른 앱·다른 링크·닫힌 링크는 거부.
 */
const UP = { upgrade: "websocket" };
const APP = "capacitor://localhost";

function setupHub() {
  const peers: LivePeer[] = [];
  const hub: LiveHub = {
    ...noLiveHub,
    async connect(_c, p) {
      peers.push(p);
      return new Response(null, { status: 204 });
    },
  };
  return { hub, peers };
}

/** 표로 붙기: 인증 헤더 없이 표만(앱 WebView 가 실제로 보내는 모양) */
const dial = (t: ReturnType<typeof createTestApp>, path: string, ticket: string) =>
  call(t, null, "GET", `${path}?ticket=${encodeURIComponent(ticket)}`, undefined, {
    ...UP,
    origin: APP,
  });

describe.each(["cookie", "bearer"] as AuthMode[])("실시간 1회용 표 (%s)", (mode) => {
  async function setup() {
    const { hub, peers } = setupHub();
    const t = createTestApp({ deps: { live: hub } });
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "다니엘", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const appId = await newApp(t, owner, spaceId);
    const otherApp = await newApp(t, owner, spaceId);
    return { t, peers, owner, friend, outsider, spaceId, appId, otherApp };
  }
  const memberTicket = (
    t: ReturnType<typeof createTestApp>,
    who: Parameters<typeof call>[1],
    appId: string,
  ) => call(t, who, "POST", `/v1/apps/${appId}/live-ticket`, {});

  it("멤버: 표로 붙으면 그 사람으로 방에 들어가고, 같은 표는 두 번 못 씀", async () => {
    const { t, peers, friend, appId } = await setup();
    const r = await memberTicket(t, friend, appId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.ticket).toMatch(/^[A-Za-z0-9_-]{22}$/);
    // 시험 시계는 부를 때마다 1ms 씩 흐름
    const left = new Date(r.body.expiresAt).getTime() - t.clock.now().getTime();
    expect(left).toBeGreaterThan(LIVE_TICKET_TTL_MS - 100);
    expect(left).toBeLessThanOrEqual(LIVE_TICKET_TTL_MS);

    // DB 에는 원문이 없음
    const rows = await db.select().from(tickets);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(r.body.ticket);
    expect(JSON.stringify(rows[0])).not.toContain(r.body.ticket);

    expect((await dial(t, `/v1/apps/${appId}/live`, r.body.ticket)).status).toBe(204);
    expect(peers).toEqual([
      expect.objectContaining({ appId, kind: "member", who: friend.userId, name: "다니엘" }),
    ]);
    const again = await dial(t, `/v1/apps/${appId}/live`, r.body.ticket);
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe("ticket_invalid");
    expect(peers).toHaveLength(1);
    expect(await db.select().from(tickets)).toEqual([]);
  });

  it("60초가 지나면 거부, 업그레이드가 아닌 요청은 표를 태우지 않음, 엉터리 표는 401", async () => {
    const { t, friend, appId } = await setup();
    const a = (await memberTicket(t, friend, appId)).body.ticket as string;
    // 업그레이드 없이 보내면 426, 표는 그대로 남음
    const plain = await call(t, null, "GET", `/v1/apps/${appId}/live?ticket=${a}`, undefined, {
      origin: APP,
    });
    expect(plain.status).toBe(426);
    t.clock.advanceMs(LIVE_TICKET_TTL_MS - 1_000);
    expect((await dial(t, `/v1/apps/${appId}/live`, a)).status).toBe(204);

    const b = (await memberTicket(t, friend, appId)).body.ticket as string;
    t.clock.advanceMs(LIVE_TICKET_TTL_MS);
    expect((await dial(t, `/v1/apps/${appId}/live`, b)).status).toBe(401);
    expect((await dial(t, `/v1/apps/${appId}/live`, "")).status).toBe(401);
    expect((await dial(t, `/v1/apps/${appId}/live`, "A".repeat(22))).status).toBe(401);
    expect((await dial(t, `/v1/apps/${appId}/live`, "A".repeat(500))).status).toBe(401);

    // 새 표를 내면 만료된 표는 치움
    await memberTicket(t, friend, appId);
    expect(await db.select().from(tickets)).toHaveLength(1);
  });

  it("다른 앱 주소·링크 주소로는 못 씀(표를 받은 앱에서만)", async () => {
    const { t, peers, owner, friend, appId, otherApp } = await setup();
    const token = await openLink(t, owner, appId);
    const a = (await memberTicket(t, friend, appId)).body.ticket as string;
    expect((await dial(t, `/v1/apps/${otherApp}/live`, a)).status).toBe(401);
    const b = (await memberTicket(t, friend, appId)).body.ticket as string;
    expect((await dial(t, `/v1/l/${token}/live`, b)).status).toBe(401);
    expect(peers).toEqual([]);
  });

  it("표를 받을 수 있는 사람: 멤버만(다른 공간 404, 로그인 없음 401, 쿠키면 Origin 필요)", async () => {
    const { t, owner, outsider, appId } = await setup();
    expect((await memberTicket(t, outsider, appId)).status).toBe(404);
    expect((await memberTicket(t, owner, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect(
      (await call(t, null, "POST", `/v1/apps/${appId}/live-ticket`, {}, { origin: WEB })).status,
    ).toBe(401);
    if (mode === "cookie") {
      const forged = await call(
        t,
        owner,
        "POST",
        `/v1/apps/${appId}/live-ticket`,
        {},
        {
          origin: "https://evil.example",
        },
      );
      expect(forged.status).toBe(403);
    }
  });

  it("표를 받은 뒤 공간을 나가거나 앱이 지워지면 붙지 못함", async () => {
    const { t, peers, owner, friend, spaceId, appId } = await setup();
    const a = (await memberTicket(t, friend, appId)).body.ticket as string;
    expect((await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect((await dial(t, `/v1/apps/${appId}/live`, a)).status).toBe(404);

    const b = (await memberTicket(t, owner, appId)).body.ticket as string;
    expect((await call(t, owner, "DELETE", `/v1/apps/${appId}`)).status).toBe(200);
    // 앱이 지워지면(소프트 삭제) 표로도 404
    expect((await dial(t, `/v1/apps/${appId}/live`, b)).status).toBe(404);
    expect(peers).toEqual([]);
  });

  it("링크 참여자: 표로 kind=link 로 붙음, 참여 전 401, 다른 링크·재발급·끄기·신고 닫힘이면 거부", async () => {
    const { t, peers, owner, appId, otherApp } = await setup();
    const token = await openLink(t, owner, appId);
    const otherToken = await openLink(t, owner, otherApp);
    const g = await joinLink(t, mode, token, "하니");
    const issue = (tk = token) => gcall(t, g, "POST", `/v1/l/${tk}/live-ticket`, {});

    const r = await issue();
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await dial(t, `/v1/l/${token}/live`, r.body.ticket)).status).toBe(204);
    expect(peers.at(-1)).toMatchObject({ appId, kind: "link", name: "하니" });
    expect((await dial(t, `/v1/l/${token}/live`, r.body.ticket)).status).toBe(401);

    // 다른 링크 참여자가 아니면 다른 링크 표는 못 받음, 받은 표로 다른 링크·멤버 주소에 못 붙음
    expect((await issue(otherToken)).status).toBe(401);
    expect((await dial(t, `/v1/l/${otherToken}/live`, (await issue()).body.ticket)).status).toBe(
      401,
    );
    expect((await dial(t, `/v1/apps/${appId}/live`, (await issue()).body.ticket)).status).toBe(401);

    // 참여 전에는 표를 못 받음
    const anon: Record<string, string> =
      mode === "cookie" ? { origin: WEB } : { "x-ourkit-participant": "new" };
    expect((await gcall(t, anon, "POST", `/v1/l/${token}/live-ticket`, {})).status).toBe(401);

    // 받아 둔 뒤 재발급하면 옛 주소로도, 새 주소로도 못 붙음
    const beforeRotate = (await issue()).body.ticket as string;
    const rotated = await call(t, owner, "POST", `/v1/apps/${appId}/link/rotate`, {});
    expect((await dial(t, `/v1/l/${token}/live`, beforeRotate)).status).toBe(404);
    const g2 = await joinLink(t, mode, rotated.body.token, "준호");
    const issue2 = () => gcall(t, g2, "POST", `/v1/l/${rotated.body.token}/live-ticket`, {});

    // 끄면 404
    const beforeOff = (await issue2()).body.ticket as string;
    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { enabled: false });
    expect((await dial(t, `/v1/l/${rotated.body.token}/live`, beforeOff)).status).toBe(404);
    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { enabled: true });

    // 신고로 닫히면 403
    const beforeBlock = (await issue2()).body.ticket as string;
    await blockLink(db, appId, t.clock.now());
    const blocked = await dial(t, `/v1/l/${rotated.body.token}/live`, beforeBlock);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("link_blocked");
    expect((await issue2()).status).toBe(403);
  });

  it("깜짝 숨김 주인공은 링크로 들어와도 표를 못 받고, 받아 둔 표로도 못 붙음", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      templateId: "family-trip",
      title: "몰래 여행",
    });
    const app = r.body.id as string;
    const token = await openLink(t, owner, app);
    const g = await joinLink(t, mode, token, "몰래 손님");
    // 주인공이 로그인한 채로 링크에 참여
    const heroGuest = { ...g.headers, ...friend.headers };
    if (mode === "cookie") {
      heroGuest.cookie = `${g.headers.cookie}; ${friend.headers.cookie}`;
    }
    const before = (await gcall(t, heroGuest, "POST", `/v1/l/${token}/live-ticket`, {})).body
      .ticket as string;
    expect(before).toBeTruthy();
    const set = await call(t, owner, "PUT", `/v1/apps/${app}/surprise`, {
      userId: friend.userId,
      revealAt: "2026-12-10T09:00:00+09:00",
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect((await gcall(t, heroGuest, "POST", `/v1/l/${token}/live-ticket`, {})).status).toBe(404);
    expect((await dial(t, `/v1/l/${token}/live`, before)).status).toBe(404);
    // 멤버 표도 마찬가지
    expect((await memberTicket(t, friend, app)).status).toBe(404);
  });
});

describe("표 저장", () => {
  it("앱이 완전히 지워지면 표도 함께 지워짐(FK cascade)", async () => {
    const { hub } = setupHub();
    const t = createTestApp({ deps: { live: hub } });
    const me = await login(t, "민지", "bearer");
    const spaceId = await newSpace(t, me);
    const appId = await newApp(t, me, spaceId);
    await call(t, me, "POST", `/v1/apps/${appId}/live-ticket`, {});
    expect(await db.select().from(tickets).where(eq(tickets.appId, appId))).toHaveLength(1);
    await db.delete(apps).where(eq(apps.id, appId));
    expect(await db.select().from(tickets).where(eq(tickets.appId, appId))).toEqual([]);
  });
});
