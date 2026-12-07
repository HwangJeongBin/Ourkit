import { LIVE_CLOSE, LIVE_PING } from "@ourkit/schema";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LIVE_PING_MS, createLive, liveUrl } from "./live";

/** 브라우저 WebSocket 흉내: 보낸 것을 모으고, 테스트가 열기·메시지·닫힘을 일으킵니다. */
class FakeWs {
  static all: FakeWs[] = [];
  sent: string[] = [];
  closed: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeWs.all.push(this);
  }
  send(t: string) {
    this.sent.push(t);
  }
  close(code: number) {
    this.closed = code;
  }
  open() {
    this.onopen?.();
  }
  recv(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  drop(code = 1006) {
    this.onclose?.({ code });
  }
}

function fakeDoc() {
  let fn: (() => void) | null = null;
  return {
    visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_: string, f: () => void) => {
      fn = f;
    },
    removeEventListener: () => {
      fn = null;
    },
    set(v: DocumentVisibilityState) {
      this.visibilityState = v;
      fn?.();
    },
  };
}

function setup(url: string | (() => Promise<string>) = "ws://x/v1/apps/a1/live") {
  const doc = fakeDoc();
  const ch = createLive(url, {
    WebSocket: FakeWs as unknown as new (url: string) => WebSocket,
    document: doc as unknown as Document,
    setTimeout: ((f: () => void, ms: number) => setTimeout(f, ms)) as typeof setTimeout,
    clearTimeout: ((t: ReturnType<typeof setTimeout>) => clearTimeout(t)) as typeof clearTimeout,
    setInterval: ((f: () => void, ms: number) => setInterval(f, ms)) as typeof setInterval,
    clearInterval: ((t: ReturnType<typeof setInterval>) =>
      clearInterval(t)) as typeof clearInterval,
    random: () => 0.5,
  });
  return { ch, doc, last: () => FakeWs.all[FakeWs.all.length - 1] as FakeWs };
}

beforeEach(() => {
  FakeWs.all = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("liveUrl", () => {
  it("API 주소의 http(s) 를 ws(s) 로, 비어 있으면 지금 주소 기준", () => {
    expect(liveUrl("/v1/apps/a/live", "http://localhost:8787")).toBe(
      "ws://localhost:8787/v1/apps/a/live",
    );
    expect(liveUrl("/v1/l/t/live", "", "https://ourkit.example/l/t")).toBe(
      "wss://ourkit.example/v1/l/t/live",
    );
  });
});

describe("createLive", () => {
  it("열리면 hi 를 보내고 hello 를 받으면 open, 바뀜·신호를 전함", () => {
    const { ch, last } = setup();
    const changed = vi.fn();
    const signal = vi.fn();
    ch.on("changed", changed);
    ch.on("signal", signal);
    expect(ch.status()).toBe("connecting");
    expect(ch.send({ x: 1 })).toBe(false);

    last().open();
    expect(last().sent).toEqual(['{"t":"hi"}']);
    last().recv({ t: "hello", room: true });
    expect(ch.status()).toBe("open");
    expect(ch.room()).toBe(true);
    expect(ch.people()).toBeNull();
    last().recv({ t: "people", people: [{ name: "민지", isMe: true }] });
    expect(ch.people()).toEqual([{ name: "민지", isMe: true }]);

    last().recv({ t: "changed", target: "records", name: "answers" });
    expect(changed).toHaveBeenCalledWith("records", "answers");
    last().recv({ t: "signal", data: { a: 1 }, from: { name: "민지", isMe: false } });
    expect(signal).toHaveBeenCalledWith({ a: 1 }, { name: "민지", isMe: false });

    expect(ch.send({ x: 1 })).toBe(true);
    expect(last().sent.at(-1)).toBe('{"t":"signal","data":{"x":1}}');

    vi.advanceTimersByTime(LIVE_PING_MS);
    expect(last().sent.at(-1)).toBe(LIVE_PING);
  });

  it("끊기면 1초·2초… 간격으로 다시 붙고, 다시 붙으면 reconnected", () => {
    const { ch, last } = setup();
    const back = vi.fn();
    ch.on("reconnected", back);
    last().open();
    last().recv({ t: "hello", room: false });
    expect(back).not.toHaveBeenCalled();

    last().recv({ t: "people", people: [] });
    last().drop();
    expect(ch.status()).toBe("closed");
    expect(ch.people()).toBeNull();
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(999);
    expect(FakeWs.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWs.all).toHaveLength(2);

    // 연결이 안 되면 다음은 2초 뒤
    last().drop();
    vi.advanceTimersByTime(1999);
    expect(FakeWs.all).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWs.all).toHaveLength(3);

    last().open();
    last().recv({ t: "hello", room: false });
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("권한 재확인(4001)으로 끊기면 바로(1초) 다시 붙음", () => {
    const { last } = setup();
    last().drop(); // 2초로 늘어남
    vi.advanceTimersByTime(1000);
    last().drop(LIVE_CLOSE.reauth);
    vi.advanceTimersByTime(1000);
    expect(FakeWs.all).toHaveLength(3);
  });

  it("화면이 숨으면 닫고 다시 붙지 않다가, 돌아오면 바로 붙음", () => {
    const { ch, doc, last } = setup();
    last().open();
    last().recv({ t: "hello", room: true });
    const first = last();
    doc.set("hidden");
    expect(first.closed).toBe(1000);
    expect(ch.status()).toBe("closed");
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.all).toHaveLength(1);
    doc.set("visible");
    expect(FakeWs.all).toHaveLength(2);
  });

  it("close 뒤에는 다시 붙지 않고 알림도 없음", () => {
    const { ch, last } = setup();
    const changed = vi.fn();
    ch.on("changed", changed);
    const ws = last();
    ch.close();
    expect(ws.closed).toBe(1000);
    ws.recv({ t: "changed", target: "kv", name: "k" });
    vi.advanceTimersByTime(60_000);
    expect(FakeWs.all).toHaveLength(1);
    expect(changed).not.toHaveBeenCalled();
  });

  it("구독을 끊으면 더 받지 않고, 이상한 메시지는 무시", () => {
    const { ch, last } = setup();
    const changed = vi.fn();
    const off = ch.on("changed", changed);
    last().open();
    last().onmessage?.({ data: "not json" });
    last().onmessage?.({ data: new ArrayBuffer(2) });
    off();
    last().recv({ t: "changed", target: "kv", name: "k" });
    expect(changed).not.toHaveBeenCalled();
  });
});

describe("앱: 붙을 때마다 1회용 표", () => {
  it("다시 붙을 때 새 표로 붙고, 표를 못 받으면 잠시 뒤 다시 시도", async () => {
    let n = 0;
    let fail = false;
    const { ch, last } = setup(async () => {
      if (fail) throw new Error("offline");
      n += 1;
      return `ws://x/v1/apps/a1/live?ticket=t${n}`;
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(last().url).toBe("ws://x/v1/apps/a1/live?ticket=t1");
    last().open();
    fail = true;
    last().drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(FakeWs.all).toHaveLength(1);
    fail = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(last().url).toBe("ws://x/v1/apps/a1/live?ticket=t2");
    ch.close();
  });

  it("표를 받는 사이 닫으면 붙지 않음", async () => {
    const { ch } = setup(async () => "ws://x/v1/apps/a1/live?ticket=t");
    ch.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeWs.all).toHaveLength(0);
  });
});
