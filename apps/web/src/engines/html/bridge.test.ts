import { OurkitApiError } from "@ourkit/client";
import type { AppRecord } from "@ourkit/schema";
import { describe, expect, it, vi } from "vitest";
import { type BridgeApi, type BridgeError, createBridge, liveRoom } from "./bridge";

const USER = "6f1c1c1e-1b1a-4c3e-9d1e-2b2b2b2b2b2b";

function rec(id: string, createdAt: string, extra: Partial<AppRecord> = {}): AppRecord {
  return {
    id,
    collection: "votes",
    data: { v: id },
    author: { kind: "member", userId: USER, name: "민지", left: false },
    mine: true,
    createdAt,
    updatedAt: createdAt,
    deleted: false,
    reveal: null,
    ...extra,
  };
}

function fakeApi() {
  const calls: { fn: string; args: unknown[] }[] = [];
  const log =
    (fn: string, value: unknown) =>
    (...args: unknown[]) => {
      calls.push({ fn, args });
      return Promise.resolve(typeof value === "function" ? value(...args) : value);
    };
  const pages = [
    {
      records: [rec("b", "2026-12-05T00:00:02Z"), rec("a", "2026-12-05T00:00:01Z")],
      cursor: "c1",
      hasMore: true,
    },
    {
      records: [
        rec("a", "2026-12-05T00:00:01Z", { deleted: true }),
        rec("c", "2026-12-05T00:00:03Z"),
      ],
      cursor: "c2",
      hasMore: false,
    },
  ];
  let page = 0;
  const collection = (name: string) => ({
    list: log(`list:${name}`, () => pages[page++]),
    add: log(`add:${name}`, rec("n", "2026-12-05T00:00:09Z")),
    update: log(`update:${name}`, rec("n", "2026-12-05T00:00:09Z")),
    remove: log(`remove:${name}`, { ok: true }),
  });
  const api = {
    data: {
      storage: {
        get: log("storage.get", { key: "k", value: null }),
        set: log("storage.set", { key: "k", value: 1 }),
      },
      collection,
    },
    html: {
      local: { get: log("local.get", { items: {} }), set: log("local.set", { items: {} }) },
      members: log("members", {
        members: [
          { name: "민지", isMe: false },
          { name: "하니", isMe: true },
        ],
      }),
      scores: (name: string) => ({
        submit: log(`submit:${name}`, { best: 3, improved: true }),
        top: log(`top:${name}`, { scores: [{ rank: 1, name: "하니", score: 3, isMe: true }] }),
      }),
      secret: (key: string) => ({ check: log(`check:${key}`, { correct: true }) }),
      locked: (key: string) => ({
        open: log(
          `open:${key}`,
          key === "letter"
            ? { open: true, content: "편지" }
            : { open: false, until: null, needs: "q1" },
        ),
      }),
      draws: (key: string) => ({
        manitto: log(`manitto:${key}`, { giveTo: "민지" }),
        pick: log(`pick:${key}`, { result: ["짬뽕"] }),
        deal: log(`deal:${key}`, { card: "마피아", total: 4 }),
      }),
      photos: {
        list: log("photos.list", {
          photos: [
            {
              id: "p1",
              type: "image/jpeg",
              size: 10,
              author: { name: "민지", isMe: false },
              canRemove: false,
              createdAt: "2026-12-07T00:00:00Z",
            },
          ],
        }),
        upload: log("photos.upload", { id: "p2" }),
        // 더 큰 버퍼의 일부를 가리키는 바이트: 칸에는 그 부분만 넘어가야 함
        get: log("photos.get", {
          bytes: new Uint8Array([9, 1, 2, 3, 9]).subarray(1, 4),
          type: "image/png",
        }),
        remove: log("photos.remove", { ok: true }),
      },
    },
  } as unknown as BridgeApi;
  return { api, calls };
}

describe("HTML 앱 연결 다리(부모 쪽)", () => {
  it("ready 는 내 이름과 앱 제목, members 는 이름과 나인지만", async () => {
    const { api } = fakeApi();
    const h = createBridge(api, { title: "우리 게임" });
    expect(await h("ready", [])).toEqual({
      ok: true,
      value: { me: { name: "하니", canEdit: false }, app: { title: "우리 게임" } },
    });
    expect(await h("members", [])).toEqual({
      ok: true,
      value: [
        { name: "민지", isMe: false },
        { name: "하니", isMe: true },
      ],
    });
  });

  it("목록은 모든 쪽을 받아 지운 것을 빼고 만든 순서로, 작성자 내부 id 는 숨김", async () => {
    const { api, calls } = fakeApi();
    const r = await createBridge(api, { title: "t" })("collection.list", ["votes"]);
    expect(r.ok).toBe(true);
    const list = (r as { value: { id: string; author: unknown }[] }).value;
    expect(list.map((x) => x.id)).toEqual(["b", "c"]);
    expect(list[0]?.author).toEqual({ name: "민지", isMe: true });
    expect(JSON.stringify(list)).not.toContain(USER);
    expect(calls.map((c) => c.args[0])).toEqual([
      { after: null, limit: 100 },
      { after: "c1", limit: 100 },
    ]);
  });

  it("정해 둔 함수만, 인자 모양이 틀리면 서버를 부르지 않고 거절", async () => {
    const { api, calls } = fakeApi();
    const h = createBridge(api, { title: "t" });
    for (const [m, args] of [
      ["fetch", []],
      ["constructor", []],
      ["__proto__", []],
      ["collection.add", ["votes", [1, 2]]],
      ["collection.add", ["votes", "x"]],
      ["collection.update", ["votes", 3, {}]],
      ["scores.submit", ["s", "100", false]],
      ["scores.top", ["s", 1000, null]],
      ["local.set", [{ a: 1 }]],
      ["me.get", []],
      ["secret.check", ["q 1", "답"]],
      ["secret.check", ["q1", 3]],
      ["secret.check", ["q1", "x".repeat(501)]],
      ["locked.open", ["../x"]],
      ["draw.manitto", ["a b"]],
      ["draw.pick", ["lunch", "짜장", 1]],
      ["draw.pick", ["lunch", [], 1]],
      ["draw.pick", ["lunch", ["a"], 0]],
      ["draw.pick", ["lunch", ["a"], 1.5]],
      ["draw.deal", ["g1", [], "시민", null]],
      ["draw.deal", ["g1", ["마피아"], "", null]],
      ["draw.deal", ["g1", ["마피아"], "시민", "음식"]],
    ] as [string, unknown[]][]) {
      const r = await h(m, args);
      expect(r.ok, m).toBe(false);
    }
    expect(calls).toEqual([]);
    expect(await h("fetch", [])).toMatchObject({ error: { code: "unknown_method" } });
  });

  it("me·shared 는 범위를 부모가 정하고, 점수는 순위 배열로", async () => {
    const { api, calls } = fakeApi();
    const h = createBridge(api, { title: "t" });
    expect(await h("me.get", ["diary"])).toEqual({ ok: true, value: null });
    await h("me.set", ["diary", { a: 1 }]);
    await h("shared.get", ["settings"]);
    expect(await h("scores.submit", ["반응", 312, true])).toEqual({
      ok: true,
      value: { best: 3, improved: true },
    });
    expect(await h("scores.top", ["반응", 10, null])).toMatchObject({
      ok: true,
      value: [{ rank: 1 }],
    });
    await h("scores.top", ["반응", 5, true]);
    expect(calls).toEqual([
      { fn: "storage.get", args: ["diary", "me"] },
      { fn: "storage.set", args: ["diary", { a: 1 }, "me"] },
      { fn: "storage.get", args: ["settings", "shared"] },
      { fn: "submit:반응", args: [{ score: 312, lowerIsBetter: true }] },
      { fn: "top:반응", args: [{ n: 10 }] },
      { fn: "top:반응", args: [{ n: 5, lowerIsBetter: true }] },
    ]);
  });

  it("앱 안 설정: 공용 값 쓰기는 shared 범위로, 비밀 읽기·저장은 만든 사람·편집자만", async () => {
    const { api, calls } = fakeApi();
    const member = createBridge(api, { title: "t" });
    await member("shared.set", ["quiz", { questions: [] }]);
    expect(calls).toEqual([{ fn: "storage.set", args: ["quiz", { questions: [] }, "shared"] }]);
    for (const [m, a] of [
      ["secret.get", []],
      ["secret.set", [{ answers: { q1: "답" } }]],
    ] as const) {
      expect(await member(m, [...a])).toMatchObject({ ok: false, error: { code: "forbidden" } });
    }

    let saved: unknown = null;
    const manage = {
      secrets: vi.fn(async () => ({
        answers: { q1: ["사과"], q2: ["배"] },
        locked: { letter: { content: "편지", openAt: "2027-01-01" } },
      })),
      saveSecrets: vi.fn(async (next: unknown) => {
        saved = next;
      }),
    };
    const owner = createBridge({ ...api, manage }, { title: "t" });
    expect(await owner("ready", [])).toMatchObject({ value: { me: { canEdit: true } } });
    expect(await owner("secret.get", [])).toMatchObject({
      ok: true,
      value: { answers: { q1: ["사과"] } },
    });
    // 키마다 덮어쓰고 null 은 지움. 문자열 정답은 배열로.
    expect(
      await owner("secret.set", [{ answers: { q2: null, q3: "귤" }, locked: { letter: null } }]),
    ).toEqual({ ok: true, value: true });
    expect(saved).toEqual({ answers: { q1: ["사과"], q3: ["귤"] }, locked: {} });
    // 형식이 틀리면 저장하지 않음
    manage.saveSecrets.mockClear();
    for (const bad of [
      { answers: { "키 공백": "x" } },
      { locked: { a: { content: "" } } },
      { nope: 1 },
    ]) {
      expect((await owner("secret.set", [bad])).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(manage.saveSecrets).not.toHaveBeenCalled();
  });

  it("서버 오류는 코드와 안내문을 넘기고, 그 밖의 오류는 감춤", async () => {
    const { api } = fakeApi();
    api.data.collection = () =>
      ({
        add: () =>
          Promise.reject(new OurkitApiError(413, "payload_too_large", "기록이 너무 커요.")),
        list: () => Promise.reject(new TypeError("secret detail")),
      }) as unknown as ReturnType<BridgeApi["data"]["collection"]>;
    const h = createBridge(api, { title: "t" });
    expect(await h("collection.add", ["votes", { a: 1 }])).toEqual({
      ok: false,
      error: { code: "payload_too_large", message: "기록이 너무 커요." },
    });
    const r = await h("collection.list", ["votes"]);
    expect(JSON.stringify(r)).not.toContain("secret");
  });

  it("localStorage 저장은 한 번에 하나씩, 기다리는 동안 들어온 것은 마지막 것만", async () => {
    const sent: unknown[] = [];
    const gates: (() => void)[] = [];
    const { api } = fakeApi();
    api.html.local.set = vi.fn((items) => {
      sent.push(items);
      return new Promise((res) => gates.push(() => res({ items })));
    }) as typeof api.html.local.set;
    const h = createBridge(api, { title: "t" });
    const p1 = h("local.set", [{ n: "1" }]);
    const p2 = h("local.set", [{ n: "2" }]);
    const p3 = h("local.set", [{ n: "3" }]);
    await Promise.resolve();
    expect(sent).toEqual([{ n: "1" }]);
    gates.shift()?.();
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({ n: "3" });
    gates.shift()?.();
    expect(await Promise.all([p1, p2, p3])).toEqual([
      { ok: true, value: true },
      { ok: true, value: true },
      { ok: true, value: true },
    ]);
  });

  it("localStorage 저장은 keepalive(64KB 이하만), 화면을 떠날 때 기다리던 것을 바로 보냄", async () => {
    const sent: { items: unknown; keepalive?: boolean }[] = [];
    const gates: (() => void)[] = [];
    const { api } = fakeApi();
    api.html.local.set = vi.fn((items, o) => {
      sent.push({ items, keepalive: o?.keepalive });
      return new Promise((res) => gates.push(() => res({ items })));
    }) as typeof api.html.local.set;
    const h = createBridge(api, { title: "t" });
    void h("local.set", [{ n: "1" }]);
    void h("local.set", [{ n: "2" }]);
    await Promise.resolve();
    expect(sent).toEqual([{ items: { n: "1" }, keepalive: true }]);
    // 첫 저장이 아직 가는 중에 새로고침: 기다리던 마지막 내용을 바로 보냄
    h.flush();
    expect(sent[1]).toEqual({ items: { n: "2" }, keepalive: true });
    // 이미 보낸 것은 다시 보내지 않음
    gates.shift()?.();
    await new Promise((r) => setTimeout(r, 10));
    expect(sent).toHaveLength(2);
    h.flush();
    expect(sent).toHaveLength(2);
    // 64KB 넘는 저장은 keepalive 없이(브라우저가 거부하므로)
    for (const g of gates.splice(0)) g();
    void h("local.set", [{ big: "가".repeat(30_000) }]);
    await Promise.resolve();
    expect(sent[2]?.keepalive).toBe(false);
  });

  it("비밀: 정답 확인은 맞았는지만, 잠긴 내용은 열렸으면 content, 아니면 비어 있는 조건은 빼고", async () => {
    const { api, calls } = fakeApi();
    const h = createBridge(api, { title: "t" });
    expect(await h("secret.check", ["q1", "제주도"])).toEqual({
      ok: true,
      value: { correct: true },
    });
    expect(await h("locked.open", ["letter"])).toEqual({
      ok: true,
      value: { open: true, content: "편지" },
    });
    expect(await h("locked.open", ["hint"])).toEqual({
      ok: true,
      value: { open: false, needs: "q1" },
    });
    expect(calls).toEqual([
      { fn: "check:q1", args: ["제주도"] },
      { fn: "open:letter", args: [] },
      { fn: "open:hint", args: [] },
    ]);
  });

  it("뽑기: 마니또는 내가 챙길 사람만, 뽑기는 결과 배열만", async () => {
    const { api, calls } = fakeApi();
    const h = createBridge(api, { title: "t" });
    expect(await h("draw.manitto", ["round1"])).toEqual({ ok: true, value: { giveTo: "민지" } });
    expect(await h("draw.pick", ["lunch", ["짜장", "짬뽕"], 1])).toEqual({
      ok: true,
      value: ["짬뽕"],
    });
    expect(calls).toEqual([
      { fn: "manitto:round1", args: [] },
      { fn: "pick:lunch", args: [{ candidates: ["짜장", "짬뽕"], count: 1 }] },
    ]);
  });
  it("역할 카드: 내 카드와 받은 사람 수만, 단어 목록이 없으면 보내지 않음", async () => {
    const { api, calls } = fakeApi();
    const h = createBridge(api, { title: "t" });
    expect(await h("draw.deal", ["g1", ["마피아", "경찰"], "시민", null])).toEqual({
      ok: true,
      value: { card: "마피아", total: 4 },
    });
    await h("draw.deal", ["g2", ["라이어"], "제시어: {단어}", ["김밥", "라면"]]);
    expect(calls).toEqual([
      { fn: "deal:g1", args: [{ cards: ["마피아", "경찰"], rest: "시민" }] },
      {
        fn: "deal:g2",
        args: [{ cards: ["라이어"], rest: "제시어: {단어}", words: ["김밥", "라면"] }],
      },
    ]);
  });
  it("사진: 올리기 전 줄이고, 받은 바이트는 그 부분만, 목록은 정해 둔 정보만", async () => {
    const { api, calls } = fakeApi();
    const shrink = vi.fn(async () => ({
      bytes: new Uint8Array([0xff, 0xd8, 0xff]),
      type: "image/jpeg",
    }));
    const h = createBridge(api, { title: "t" }, { shrink });
    const file = new Blob([new Uint8Array(5)], { type: "image/heic" });
    expect(await h("photo.add", [file])).toEqual({ ok: true, value: { id: "p2" } });
    expect(shrink).toHaveBeenCalledWith(file);
    expect(calls.at(-1)).toEqual({
      fn: "photos.upload",
      args: [new Uint8Array([0xff, 0xd8, 0xff]), "image/jpeg"],
    });

    const got = (await h("photo.get", ["p1"])) as { value: { bytes: ArrayBuffer; type: string } };
    expect(got.value.type).toBe("image/png");
    expect(got.value.bytes).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(got.value.bytes)]).toEqual([1, 2, 3]);

    expect(await h("photo.list", [])).toEqual({
      ok: true,
      value: [
        {
          id: "p1",
          author: { name: "민지", isMe: false },
          canRemove: false,
          createdAt: "2026-12-07T00:00:00Z",
        },
      ],
    });
    expect(await h("photo.remove", ["p1"])).toEqual({ ok: true, value: true });
  });

  it("사진: 파일이 아니면 줄이지도 올리지도 않고 거절", async () => {
    const { api, calls } = fakeApi();
    const shrink = vi.fn();
    const h = createBridge(api, { title: "t" }, { shrink });
    for (const args of [["data:image/png;base64,AAAA"], [{}], [], [new Blob([]), 1]]) {
      const r = await h("photo.add", args);
      expect(r.ok).toBe(false);
    }
    expect(await h("photo.get", [""])).toMatchObject({ ok: false });
    expect(shrink).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("방 신호: 연결 다리로 받아 실시간 연결로 보내고, 크기·빈도 한도를 넘거나 연결이 없으면 거절", async () => {
    const { api } = fakeApi();
    const sent: unknown[] = [];
    let t = 1_000_000;
    const h = createBridge(
      { ...api, room: { send: (d) => void sent.push(d) } },
      { title: "t" },
      { now: () => t },
    );
    expect(await h("room.send", [{ type: "heart" }])).toEqual({ ok: true, value: true });
    expect(await h("room.send", [null])).toEqual({ ok: true, value: true });
    expect(sent).toEqual([{ type: "heart" }, null]);
    expect(await h("room.send", [])).toMatchObject({ ok: false, error: { code: "bad_request" } });
    // 2KB 넘는 신호는 보내지 않음
    expect(await h("room.send", ["가".repeat(700)])).toMatchObject({
      ok: false,
      error: { code: "too_big" },
    });
    // 1초에 10개까지(앞의 2개 포함)
    for (let i = 0; i < 8; i++) expect((await h("room.send", [i])).ok).toBe(true);
    expect(await h("room.send", [9])).toMatchObject({ ok: false, error: { code: "rate_limited" } });
    t += 1000;
    expect((await h("room.send", [10])).ok).toBe(true);
    expect(sent).toHaveLength(11);

    // 방을 넘겨받지 못한 화면(연결 없음)
    const off = createBridge(api, { title: "t" });
    expect(await off("room.send", [1])).toMatchObject({
      ok: false,
      error: { code: "unavailable" },
    });
  });

  it("방 신호 처리기: 링크 참여자는 거부, 연결 전·끊김은 unavailable", () => {
    let live: { room(): boolean | null; send(d: unknown): boolean } | null = null;
    const r = liveRoom(() => live);
    const code = () => {
      try {
        r.send({ a: 1 });
        return "ok";
      } catch (e) {
        return (e as BridgeError).code;
      }
    };
    expect(code()).toBe("unavailable");
    const send = vi.fn(() => true);
    live = { room: () => false, send };
    expect(code()).toBe("room_members_only");
    expect(send).not.toHaveBeenCalled();
    live = { room: () => null, send: () => false };
    expect(code()).toBe("unavailable");
    live = { room: () => true, send };
    expect(code()).toBe("ok");
    expect(send).toHaveBeenCalledWith({ a: 1 });
  });
});
