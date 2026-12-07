import { noLiveHub } from "@ourkit/api";
import { describe, expect, it } from "vitest";
import { LIVE_PEER_HEADER, doLiveHub } from "../src/adapters";

/** 방(DO) 대신 요청을 기록하는 가짜 네임스페이스 */
function fakeNamespace(status = 204) {
  const calls: { name: string; url: string; method: string; headers: Headers; body: string }[] = [];
  const ns = {
    idFromName: (name: string) => ({ name }),
    get: (id: { name: string }) => ({
      async fetch(url: string, init: RequestInit = {}) {
        calls.push({
          name: id.name,
          url,
          method: init.method ?? "GET",
          headers: new Headers(init.headers),
          body: String(init.body ?? ""),
        });
        return new Response(null, { status });
      },
    }),
  } as unknown as DurableObjectNamespace;
  return { ns, calls };
}

const peer = {
  id: "c1",
  appId: "app-1",
  kind: "member" as const,
  who: "u1",
  name: "민지",
  at: 0,
};

describe("doLiveHub", () => {
  it("바인딩이 없으면 실시간 없이", () => {
    expect(doLiveHub(undefined)).toBe(noLiveHub);
  });

  it("앱 id 로 방을 고르고, 알림에는 이름만 보냄", async () => {
    const { ns, calls } = fakeNamespace();
    const hub = doLiveHub(ns);
    await hub.publish({
      appId: "app-1",
      spaceId: "s1",
      target: "records",
      name: "answers",
      at: new Date(),
    });
    await hub.disconnect("app-2", { kind: "link" });
    await hub.disconnect("app-3");
    expect(calls.map((c) => [c.name, c.url, c.method, c.body])).toEqual([
      ["app-1", "https://live/publish", "POST", '{"target":"records","name":"answers"}'],
      ["app-2", "https://live/disconnect", "POST", '{"kind":"link"}'],
      ["app-3", "https://live/disconnect", "POST", "{}"],
    ]);
  });

  it("연결: 확인된 신원을 헤더로(한글은 인코딩), 방이 가득 차면 429, 실패면 503", async () => {
    const full = fakeNamespace(429);
    await expect(doLiveHub(full.ns).connect({} as never, peer)).rejects.toMatchObject({
      status: 429,
    });
    const c = full.calls[0];
    expect(c?.name).toBe("app-1");
    expect(c?.headers.get("upgrade")).toBe("websocket");
    expect(JSON.parse(decodeURIComponent(c?.headers.get(LIVE_PEER_HEADER) ?? ""))).toEqual(peer);

    const broken = fakeNamespace(500);
    await expect(doLiveHub(broken.ns).connect({} as never, peer)).rejects.toMatchObject({
      status: 503,
    });
  });

  it("방 요청이 실패하면 오류로(쓰기 응답에는 영향 없이 뒤에서 기록됨)", async () => {
    const { ns } = fakeNamespace(500);
    await expect(doLiveHub(ns).disconnect("app-1")).rejects.toThrow();
  });
});
