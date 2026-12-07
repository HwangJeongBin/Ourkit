import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { LIVE_CLOSE, LIVE_LIMITS } from "@ourkit/schema";
import { describe, expect, it, vi } from "vitest";
import { WebSocket } from "ws";
import { createNodeLiveHub } from "../src/adapters/node-live";
import type { AppChange, LiveHub, LivePeer, LiveTarget } from "../src/lib/live";
import { type RoomSocket, createRoom } from "../src/lib/live-room";
import { addMember, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, WEB, call, createTestApp, login } from "./helpers";

/**
 * 실시간(⑫, docs/stage3-realtime-design.md 3장)
 * - 연결은 데이터 API 와 같은 관문으로 확인: 다른 공간·없는 앱 404, 쿠키면 Origin 이 허용 목록이어야 함
 * - 방(지금 있는 사람·신호)은 공간 멤버만, 링크 참여자는 "바뀜" 알림만
 * - 알림에는 내용이 없음, 오래된 연결은 끊고 재확인, 앱 삭제·탈퇴·링크 변경·깜짝 숨김이면 끊음
 */

// ── 방 로직(런타임과 무관) ──

function fakeSocket(peer: Partial<LivePeer> & { who: string }) {
  const sent: Record<string, unknown>[] = [];
  const closed: number[] = [];
  const s: RoomSocket = {
    peer: { id: crypto.randomUUID(), appId: "a", kind: "member", name: peer.who, at: 0, ...peer },
    send: (t) => sent.push(JSON.parse(t)),
    close: (code) => closed.push(code),
  };
  return { s, sent, closed };
}

function roomWith(...socks: ReturnType<typeof fakeSocket>[]) {
  let t = 1000;
  const list = socks.map((x) => x.s);
  const room = createRoom({ sockets: () => list, now: () => t });
  return {
    room,
    list,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

const ofType = (sent: Record<string, unknown>[], type: string) => sent.filter((m) => m.t === type);

describe("방 로직", () => {
  it("지금 있는 사람: 멤버에게만, 같은 사람 여러 창은 한 번, isMe 는 받는 사람 기준, id 는 보내지 않음", () => {
    const a1 = fakeSocket({ who: "u-a", name: "민지" });
    const a2 = fakeSocket({ who: "u-a", name: "민지" });
    const b = fakeSocket({ who: "u-b", name: "다니엘" });
    const g = fakeSocket({ who: "p-1", name: "익명 1", kind: "link" });
    const { room } = roomWith(a1, a2, b, g);
    room.message(g.s, '{"t":"hi"}');
    expect(g.sent).toEqual([{ t: "hello", room: false }]);
    room.message(a1.s, '{"t":"hi"}');
    expect(a1.sent[0]).toEqual({ t: "hello", room: true });
    expect(ofType(b.sent, "people").at(-1)).toEqual({
      t: "people",
      people: [
        { name: "민지", isMe: false },
        { name: "다니엘", isMe: true },
      ],
    });
    expect(ofType(a2.sent, "people").at(-1)?.people).toEqual([
      { name: "민지", isMe: true },
      { name: "다니엘", isMe: false },
    ]);
    expect(ofType(g.sent, "people")).toEqual([]);
    expect(JSON.stringify([a1.sent, b.sent])).not.toContain("u-a");

    // 나간 연결은 목록에서 빠짐(닫힌 연결이 아직 남아 있어도)
    room.closed(b.s);
    expect(ofType(a1.sent, "people").at(-1)?.people).toEqual([{ name: "민지", isMe: true }]);
  });

  it("신호: 링크 참여자는 거부, 멤버 신호는 보낸 연결을 빼고 멤버에게만", () => {
    const a = fakeSocket({ who: "u-a", name: "민지" });
    const a2 = fakeSocket({ who: "u-a", name: "민지" });
    const b = fakeSocket({ who: "u-b", name: "다니엘" });
    const g = fakeSocket({ who: "p-1", kind: "link" });
    const { room } = roomWith(a, a2, b, g);
    room.message(g.s, JSON.stringify({ t: "signal", data: { type: "heart" } }));
    expect(g.sent.at(-1)).toMatchObject({ t: "error", code: "room_members_only" });
    expect(ofType(a.sent, "signal")).toEqual([]);

    room.message(a.s, JSON.stringify({ t: "signal", data: { type: "heart" } }));
    expect(ofType(b.sent, "signal")).toEqual([
      { t: "signal", data: { type: "heart" }, from: { name: "민지", isMe: false } },
    ]);
    expect(ofType(a2.sent, "signal")[0]?.from).toEqual({ name: "민지", isMe: true });
    expect(ofType(a.sent, "signal")).toEqual([]);
    expect(ofType(g.sent, "signal")).toEqual([]);
  });

  it("신호 크기·빈도 제한, 잘못된 메시지", () => {
    const a = fakeSocket({ who: "u-a" });
    const b = fakeSocket({ who: "u-b" });
    const { room, advance } = roomWith(a, b);
    const big = "가".repeat(Math.ceil(LIVE_LIMITS.maxSignalBytes / 3) + 1);
    room.message(a.s, JSON.stringify({ t: "signal", data: big }));
    expect(a.sent.at(-1)).toMatchObject({ t: "error", code: "too_big" });
    room.message(a.s, null);
    expect(a.sent.at(-1)).toMatchObject({ t: "error", code: "too_big" });
    room.message(a.s, "not json");
    expect(a.sent.at(-1)).toMatchObject({ t: "error", code: "bad_request" });
    room.message(a.s, '{"t":"signal"}');
    expect(a.sent.at(-1)).toMatchObject({ t: "error", code: "bad_request" });
    expect(ofType(b.sent, "signal")).toEqual([]);

    for (let i = 0; i < LIVE_LIMITS.signalsPerSecond + 2; i++) {
      room.message(a.s, JSON.stringify({ t: "signal", data: i }));
    }
    expect(ofType(b.sent, "signal")).toHaveLength(LIVE_LIMITS.signalsPerSecond);
    expect(a.sent.at(-1)).toMatchObject({ t: "error", code: "rate_limited" });
    advance(1000);
    room.message(a.s, JSON.stringify({ t: "signal", data: "다음 초" }));
    expect(ofType(b.sent, "signal")).toHaveLength(LIVE_LIMITS.signalsPerSecond + 1);
  });

  it("바뀜 알림은 이름만(내용 없음), 권한 확인이 오래된 연결은 끊고 보내지 않음", () => {
    const a = fakeSocket({ who: "u-a", at: 1000 });
    const old = fakeSocket({ who: "u-b", at: 1000 - LIVE_LIMITS.reauthMs });
    const { room } = roomWith(a, old);
    const change = { target: "records", name: "notes", text: "비밀" } as unknown as AppChange;
    room.publish(change);
    expect(a.sent).toEqual([{ t: "changed", target: "records", name: "notes" }]);
    expect(old.sent).toEqual([]);
    expect(old.closed).toEqual([LIVE_CLOSE.reauth]);
    // 오래된 연결이 보낸 메시지도 처리하지 않음
    room.message(old.s, JSON.stringify({ t: "signal", data: 1 }));
    expect(ofType(a.sent, "signal")).toEqual([]);
  });

  it("끊기: 고른 연결만", () => {
    const a = fakeSocket({ who: "u-a" });
    const b = fakeSocket({ who: "u-b" });
    const g = fakeSocket({ who: "p-1", kind: "link" });
    const { room } = roomWith(a, b, g);
    room.disconnect({ kind: "link" });
    expect([a.closed, b.closed, g.closed]).toEqual([[], [], [LIVE_CLOSE.gone]]);
    room.disconnect({ who: "u-b" });
    expect([a.closed, b.closed]).toEqual([[], [LIVE_CLOSE.gone]]);
    room.disconnect();
    expect(a.closed).toEqual([LIVE_CLOSE.gone]);
  });
});

// ── 연결 관문(권한) ──

function recordingHub() {
  const peers: LivePeer[] = [];
  const cuts: [string, LiveTarget | undefined][] = [];
  const changes: AppChange[] = [];
  const hub: LiveHub = {
    async connect(_c, p) {
      peers.push(p);
      return new Response(null, { status: 204 });
    },
    publish: (c) => void changes.push(c),
    disconnect: (appId, target) => void cuts.push([appId, target]),
  };
  return { hub, peers, cuts, changes };
}

const UP = { upgrade: "websocket" };
const EVIL = "https://evil.example";

describe.each(["cookie", "bearer"] as AuthMode[])("연결 관문 (%s)", (mode) => {
  async function setup() {
    const rec = recordingHub();
    const t = createTestApp({ deps: { live: rec.hub } });
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "다니엘", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const appId = await newApp(t, owner, spaceId);
    const otherSpace = await newSpace(t, outsider);
    const otherApp = await newApp(t, outsider, otherSpace);
    return { t, rec, owner, friend, outsider, spaceId, appId, otherApp };
  }
  const live = (appId: string) => `/v1/apps/${appId}/live`;

  it("멤버는 연결, 확인된 신원만 방에 넘김. 다른 공간·없는 앱 404, 로그인 없음 401, 업그레이드 아님 426", async () => {
    const { t, rec, owner, friend, outsider, appId, otherApp } = await setup();
    expect((await call(t, friend, "GET", live(appId), undefined, UP)).status).toBe(204);
    expect(rec.peers).toEqual([
      {
        id: expect.any(String),
        appId,
        kind: "member",
        who: friend.userId,
        name: "다니엘",
        at: expect.any(Number),
      },
    ]);
    expect((await call(t, outsider, "GET", live(appId), undefined, UP)).status).toBe(404);
    expect((await call(t, owner, "GET", live(otherApp), undefined, UP)).status).toBe(404);
    const none = "00000000-0000-4000-8000-000000000000";
    expect((await call(t, owner, "GET", live(none), undefined, UP)).status).toBe(404);
    expect((await call(t, owner, "GET", live("x"), undefined, UP)).status).toBe(404);
    expect(
      (await call(t, null, "GET", live(appId), undefined, { ...UP, origin: WEB })).status,
    ).toBe(401);
    expect((await call(t, owner, "GET", live(appId))).status).toBe(426);
    expect(rec.peers).toHaveLength(1);
  });

  it("쿠키로 붙으면 Origin 이 허용 목록이어야 함(다른 사이트의 몰래 연결 차단)", async () => {
    const { t, rec, owner, appId } = await setup();
    const forged = await call(t, owner, "GET", live(appId), undefined, { ...UP, origin: EVIL });
    const { origin: _drop, ...rest } = owner.headers;
    const noOrigin = { ...owner, headers: rest };
    const missing = await call(t, noOrigin, "GET", live(appId), undefined, UP);
    if (mode === "cookie") {
      expect(forged.status).toBe(403);
      expect(missing.status).toBe(403);
      expect(rec.peers).toEqual([]);
    } else {
      // Bearer 는 페이지 스크립트가 붙일 수 없는 값이라 Origin 과 무관
      expect(forged.status).toBe(204);
      expect(missing.status).toBe(204);
    }
  });

  it("링크 참여자는 kind=link 로 연결. 참여 전 401, 꺼진 링크 404, 쿠키면 Origin 검사", async () => {
    const { t, rec, owner, appId } = await setup();
    const token = await openLink(t, owner, appId);
    const g = await joinLink(t, mode, token, "하니");
    const path = `/v1/l/${token}/live`;
    expect((await call(t, null, "GET", path, undefined, { ...g.headers, ...UP })).status).toBe(204);
    expect(rec.peers.at(-1)).toMatchObject({ appId, kind: "link", name: "하니" });
    expect(rec.peers.at(-1)?.who).not.toBe(g.secret);
    const forged = await call(t, null, "GET", path, undefined, {
      ...g.headers,
      ...UP,
      origin: EVIL,
    });
    expect(forged.status).toBe(mode === "cookie" ? 403 : 204);
    const anon: Record<string, string> =
      mode === "cookie" ? { origin: WEB } : { "x-ourkit-participant": "new" };
    expect((await call(t, null, "GET", path, undefined, { ...anon, ...UP })).status).toBe(401);

    // 링크 설정을 바꾸면 링크 참여자 연결을 끊고, 끈 링크로는 다시 붙지 못함
    rec.cuts.length = 0;
    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { enabled: false });
    expect(rec.cuts).toEqual([[appId, { kind: "link" }]]);
    expect((await call(t, null, "GET", path, undefined, { ...g.headers, ...UP })).status).toBe(404);
  });

  it("쓰기는 이름만 알리고, 앱 삭제·탈퇴·링크 재발급이면 연결을 끊음", async () => {
    const { t, rec, owner, friend, spaceId, appId } = await setup();
    await call(t, friend, "POST", `/v1/apps/${appId}/data/collections/answers`, {
      questionId: "q1",
      text: "안녕",
    });
    expect(rec.changes.map((c) => [c.appId, c.target, c.name])).toEqual([
      [appId, "records", "answers"],
    ]);

    await openLink(t, owner, appId);
    rec.cuts.length = 0;
    await call(t, owner, "POST", `/v1/apps/${appId}/link/rotate`, {});
    expect(rec.cuts).toEqual([[appId, { kind: "link" }]]);

    rec.cuts.length = 0;
    expect((await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect(rec.cuts).toEqual([[appId, { kind: "member", who: friend.userId }]]);
    expect((await call(t, friend, "GET", live(appId), undefined, UP)).status).toBe(404);

    rec.cuts.length = 0;
    expect((await call(t, owner, "DELETE", `/v1/apps/${appId}`)).status).toBe(200);
    expect(rec.cuts).toEqual([[appId, undefined]]);
    expect((await call(t, owner, "GET", live(appId), undefined, UP)).status).toBe(404);
  });

  it("깜짝 숨김 주인공은 연결이 끊기고 다시 붙으면 404", async () => {
    const { t, rec, owner, friend, spaceId } = await setup();
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "몰래 생일",
      html: "<p>몰래</p>",
    });
    const app = r.body.id as string;
    expect((await call(t, friend, "GET", live(app), undefined, UP)).status).toBe(204);
    const set = await call(t, owner, "PUT", `/v1/apps/${app}/surprise`, {
      userId: friend.userId,
      revealAt: "2026-12-10T09:00:00+09:00",
    });
    expect(set.status, JSON.stringify(set.body)).toBe(200);
    expect(rec.cuts).toContainEqual([app, { who: friend.userId }]);
    expect((await call(t, friend, "GET", live(app), undefined, UP)).status).toBe(404);
  });
});

// ── Node 허브: 실제 WebSocket 으로 끝까지 ──

interface Client {
  ws: WebSocket;
  msgs: Record<string, unknown>[];
  closed: Promise<number>;
}

async function connect(url: string, headers: Record<string, string>): Promise<Client> {
  const ws = new WebSocket(url, { headers });
  const msgs: Record<string, unknown>[] = [];
  ws.on("message", (d) => msgs.push(JSON.parse(String(d))));
  const closed = new Promise<number>((res) => ws.on("close", (code) => res(code)));
  await once(ws, "open");
  ws.send('{"t":"hi"}');
  await vi.waitFor(() => expect(msgs.some((m) => m.t === "hello")).toBe(true));
  return { ws, msgs, closed };
}

/** 연결이 거부될 때의 HTTP 상태 */
function refused(url: string, headers: Record<string, string>) {
  return new Promise<number>((res) => {
    const ws = new WebSocket(url, { headers });
    ws.on("unexpected-response", (_req, r) => {
      res(r.statusCode ?? 0);
      ws.terminate();
    });
    ws.on("open", () => {
      res(101);
      ws.close();
    });
    ws.on("error", () => {});
  });
}

describe("Node 허브(실제 연결)", () => {
  it("멤버 둘·링크 참여자 하나: 사람 목록·신호·바뀜 알림, 위조 Origin·다른 공간 거부, 앱 삭제 시 끊김", async () => {
    let now = () => Date.now();
    const live = createNodeLiveHub(() => now());
    const t = createTestApp({ deps: { live: live.hub } });
    now = () => t.clock.now().getTime();
    const server = serve({ fetch: t.app.fetch, port: 0 });
    server.on("upgrade", (req, socket, head) => {
      void live.handleUpgrade(t.app.fetch, req, socket, head);
    });
    await once(server, "listening");
    const base = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const owner = await login(t, "민지", "cookie");
      const friend = await login(t, "다니엘", "bearer");
      const outsider = await login(t, "해린", "cookie");
      const spaceId = await newSpace(t, owner);
      await addMember(t, owner, spaceId, friend);
      const appId = await newApp(t, owner, spaceId);
      const token = await openLink(t, owner, appId);
      const g = await joinLink(t, "cookie", token, "하니");
      const url = `${base}/v1/apps/${appId}/live`;

      expect(await refused(url, { ...owner.headers, origin: EVIL })).toBe(403);
      expect(await refused(url, outsider.headers)).toBe(404);

      const a = await connect(url, owner.headers);
      expect(a.msgs[0]).toEqual({ t: "hello", room: true });
      const b = await connect(url, friend.headers);
      await vi.waitFor(() =>
        expect(a.msgs.at(-1)).toEqual({
          t: "people",
          people: [
            { name: "민지", isMe: true },
            { name: "다니엘", isMe: false },
          ],
        }),
      );
      const guest = await connect(`${base}/v1/l/${token}/live`, g.headers);
      expect(guest.msgs[0]).toEqual({ t: "hello", room: false });

      // 링크 참여자의 신호는 거부, 멤버 신호는 멤버에게만
      guest.ws.send(JSON.stringify({ t: "signal", data: "몰래" }));
      await vi.waitFor(() =>
        expect(guest.msgs.at(-1)).toMatchObject({ code: "room_members_only" }),
      );
      b.ws.send(JSON.stringify({ t: "signal", data: { type: "heart" } }));
      await vi.waitFor(() =>
        expect(a.msgs.at(-1)).toEqual({
          t: "signal",
          data: { type: "heart" },
          from: { name: "다니엘", isMe: false },
        }),
      );
      b.ws.send('{"t":"ping"}');
      await vi.waitFor(() => expect(b.msgs.at(-1)).toEqual({ t: "pong" }));

      // 쓰기 → 모두에게 이름만
      const add = await gcall(t, g, "POST", `/v1/l/${token}/data/collections/answers`, {
        questionId: "q1",
        text: "비밀 답",
      });
      expect(add.status).toBe(201);
      for (const c of [a, b, guest]) {
        await vi.waitFor(() =>
          expect(c.msgs.at(-1)).toEqual({ t: "changed", target: "records", name: "answers" }),
        );
      }
      expect(JSON.stringify(guest.msgs)).not.toMatch(/다니엘|민지|heart|비밀/);

      // 앱 삭제 → 모두 끊김
      expect((await call(t, owner, "DELETE", `/v1/apps/${appId}`)).status).toBe(200);
      expect(await Promise.all([a.closed, b.closed, guest.closed])).toEqual([
        LIVE_CLOSE.gone,
        LIVE_CLOSE.gone,
        LIVE_CLOSE.gone,
      ]);
      expect(await refused(url, owner.headers)).toBe(404);
    } finally {
      server.close();
    }
  });
});
