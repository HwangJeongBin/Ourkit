import { describe, expect, it, vi } from "vitest";
import { createWebCore } from "./core";
import { bootstrapScript, injectBootstrap, runCsp, scriptJson } from "./run";

const TICKET = `${"a".repeat(40)}.${"b".repeat(43)}`;
const USER_HTML =
  '<!doctype html><html lang="ko"><head><meta name="viewport" content="width=device-width"><title>내 앱</title><script>window.mine = 1</script></head><body>안녕</body></html>';

function core(requestApi: (path: string, init: RequestInit) => Promise<Response>) {
  return createWebCore({
    indexHtml: async () => "<!doctype html><html><head></head><body>SPA</body></html>",
    requestApi,
    publicOrigin: "https://ourkit.test/",
    runTimeoutMs: 50,
  });
}

describe("HTML 앱 실행 칸 /run/h", () => {
  it("CSP 헤더로 격리(직접 열어도 sandbox), 같은 출처·팝업·최상위 이동·네트워크는 막음", () => {
    const csp = runCsp();
    expect(csp).toMatch(/^sandbox allow-scripts allow-forms allow-modals;/);
    expect(csp).not.toMatch(/allow-same-origin|allow-top-navigation|allow-popups/);
    for (const d of [
      "default-src 'none'",
      "connect-src 'none'",
      "form-action 'none'",
      "frame-src 'none'",
      "base-uri 'none'",
      "img-src data: blob: https:",
    ]) {
      expect(csp).toContain(d);
    }
  });

  it("실행 표로 API 에서 HTML 을 읽어 연결 코드를 사용자 스크립트보다 먼저 넣음", async () => {
    const paths: string[] = [];
    const res = await core(async (path) => {
      paths.push(path);
      return Response.json({ title: "우리 게임", html: USER_HTML, local: { best: "</script>" } });
    }).request(`/run/h/${TICKET}`);
    expect(paths).toEqual([`/v1/run/${TICKET}`]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(runCsp());
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html.startsWith("<!doctype html>")).toBe(true);
    const boot = html.indexOf('install("localStorage"');
    expect(boot).toBeGreaterThan(html.indexOf("<head>"));
    expect(boot).toBeLessThan(html.indexOf("window.mine = 1"));
    // 부모 출처로만 메시지를 보냄
    expect(html).toContain('"parentOrigin":"https://ourkit.test"');
    // 본인 localStorage 첫 내용이 연결 코드 안에(</script> 로 새지 않게)
    expect(html).toContain('"local":{"best":"\\u003c/script\\u003e"}');
    // 이미 viewport 가 있으면 더 넣지 않음
    expect(html.match(/name="viewport"/g)).toHaveLength(1);
  });

  it("앱 화면(?parent=)은 정해 둔 앱 출처만 부모로 받고, 다른 값은 웹 출처 그대로", async () => {
    const ok = () => Response.json({ title: "t", html: USER_HTML, local: null });
    const html = async (q: string) =>
      (await core(async () => ok()).request(`/run/h/${TICKET}${q}`)).text();
    expect(await html("?parent=https%3A%2F%2Flocalhost")).toContain(
      '"parentOrigin":"https://localhost"',
    );
    expect(await html("?parent=capacitor%3A%2F%2Flocalhost")).toContain(
      '"parentOrigin":"capacitor://localhost"',
    );
    for (const q of ["?parent=https%3A%2F%2Fevil.com", "?parent=*", "?parent=null"]) {
      expect(await html(q)).toContain('"parentOrigin":"https://ourkit.test"');
    }
    const expired = await core(async () => new Response(null, { status: 404 })).request(
      `/run/h/${TICKET}?parent=https%3A%2F%2Flocalhost`,
    );
    expect(await expired.text()).toContain('"https://localhost"');
  });

  it("표 모양이 틀리면 API 를 부르지 않고, 만료·없음·실패는 부모에게 알리는 격리된 안내 화면", async () => {
    let called = 0;
    const c404 = core(async () => {
      called++;
      return Response.json({ error: { code: "not_found" } }, { status: 404 });
    });
    const bad = await c404.request("/run/h/not-a-ticket");
    expect(bad.status).toBe(404);
    expect(called).toBe(0);
    expect(bad.headers.get("content-security-policy")).toBe(runCsp());

    const expired = await c404.request(`/run/h/${TICKET}`);
    expect(expired.status).toBe(404);
    expect(expired.headers.get("content-security-policy")).toBe(runCsp());
    expect(await expired.text()).toContain('type: "expired"');

    const slow = core(
      (_p, init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("timeout"))),
        ),
    );
    const failed = await slow.request(`/run/h/${TICKET}`);
    expect(failed.status).toBe(502);
    expect(await failed.text()).toContain('type: "failed"');

    const broken = await core(async () => Response.json({ nope: 1 })).request(`/run/h/${TICKET}`);
    expect(broken.status).toBe(502);
  });

  it("/run 의 다른 경로(앱 WebView 용)는 그대로 SPA", async () => {
    const res = await core(async () => new Response(null, { status: 404 })).request("/run/a/1");
    expect(await res.text()).toContain("SPA");
    expect(res.headers.get("content-security-policy")).toBe("frame-src 'self'");
  });
});

describe("연결 코드 끼워 넣기", () => {
  const S = "/*boot*/";
  it("head 가 없으면 html 뒤, 그것도 없으면 doctype 뒤, 아무것도 없으면 맨 앞", () => {
    expect(injectBootstrap("<!DOCTYPE html><html><body>x</body></html>", S)).toMatch(
      /^<!DOCTYPE html><html><meta charset="utf-8"><meta name="viewport"[^>]*><script>\/\*boot\*\/<\/script><body>/,
    );
    expect(injectBootstrap("<!doctype html><p>x</p>", S)).toMatch(
      /^<!doctype html><meta charset="utf-8">.*<script>\/\*boot\*\/<\/script><p>x<\/p>$/,
    );
    expect(injectBootstrap("<p>x</p>", S)).toMatch(/^<meta charset="utf-8">.*<p>x<\/p>$/);
    // <header> 는 <head> 로 보지 않음
    expect(injectBootstrap("<html><header>h</header></html>", S)).toMatch(
      /^<html><meta charset="utf-8">.*<script>\/\*boot\*\/<\/script><header>/,
    );
  });

  it("연결 코드는 한 줄로 들어가 사용자 HTML 의 줄 번호(오류 위치)가 그대로", () => {
    const script = bootstrapScript({ title: "t", parentOrigin: "https://ourkit.test" });
    expect(script).not.toContain("\n");
    const out = injectBootstrap(USER_HTML.replace("<body>", "\n<body>\n"), script);
    expect(out.split("\n")).toHaveLength(3);
    // 한 줄로 합쳐도 문법이 맞음
    expect(() => new Function(script)).not.toThrow();
  });

  it("제목에 </script> 가 있어도 연결 코드 밖으로 새지 않음", () => {
    const evil = '</script><script>alert("x")</script>';
    expect(scriptJson({ t: evil })).not.toContain("<");
    const script = bootstrapScript({ title: evil, parentOrigin: "https://ourkit.test" });
    expect(script).not.toContain("</script>");
    expect(script).not.toContain("`");
  });
});

/** 연결 코드를 가짜 창에서 돌려 봄(브라우저 없이 동작 확인) */
function boot(local: Record<string, string> = {}) {
  const listeners = new Map<string, ((e: unknown) => void)[]>();
  const on = (t: string, f: (e: unknown) => void) =>
    listeners.set(t, [...(listeners.get(t) ?? []), f]);
  const sent: Record<string, unknown>[] = [];
  const parent = {
    postMessage: (m: Record<string, unknown>, origin: string) => sent.push({ ...m, origin }),
  };
  const win: Record<string, unknown> = { parent, addEventListener: on };
  const doc = { visibilityState: "visible", addEventListener: on, removeEventListener: () => {} };
  const script = bootstrapScript({ title: "t", parentOrigin: "https://ourkit.test", local });
  new Function("window", "document", script)(win, doc);
  const fire = (t: string, e: unknown) => {
    for (const f of listeners.get(t) ?? []) f(e);
  };
  const reply = (
    data: Record<string, unknown>,
    source: unknown = parent,
    origin = "https://ourkit.test",
  ) =>
    fire("message", {
      source,
      origin,
      data: { __ourkit: 1, type: "result", ...data },
      stopImmediatePropagation() {},
    });
  return { win, sent, fire, reply };
}

describe("연결 코드 동작(window.ourkit·localStorage)", () => {
  it("window.ourkit 은 바꿀 수 없고, 호출은 부모 출처로만 보내며 부모 창의 답만 받음", async () => {
    const b = boot();
    const ourkit = b.win.ourkit as {
      members: () => Promise<unknown>;
      collection: (n: string) => { add: (d: unknown) => Promise<unknown> };
    };
    expect(Object.isFrozen(ourkit)).toBe(true);
    expect(() => {
      b.win.ourkit = null;
    }).toThrow(TypeError);
    expect(b.win.ourkit).toBe(ourkit);

    const p = ourkit.members();
    expect(b.sent.at(-1)).toMatchObject({
      type: "call",
      method: "members",
      args: [],
      origin: "https://ourkit.test",
    });
    const id = b.sent.at(-1)?.id;
    // 다른 창·다른 출처가 보낸 가짜 답은 무시
    b.reply({ id, ok: true, value: "fake" }, {});
    b.reply({ id, ok: true, value: "fake" }, b.win.parent, "null");
    b.reply({ id, ok: true, value: [{ name: "민지", isMe: true }] });
    expect(await p).toEqual([{ name: "민지", isMe: true }]);

    const q = ourkit.collection("votes").add({ a: 1 });
    b.reply({ id: b.sent.at(-1)?.id, ok: false, error: { code: "too_large", message: "커요" } });
    await expect(q).rejects.toMatchObject({
      name: "OurkitError",
      code: "too_large",
      message: "커요",
    });
    // 비밀은 부모에게 묻기만(키·답을 문자열로)
    void (b.win.ourkit as { secret: { check: (k: string, a: unknown) => unknown } }).secret.check(
      "q1",
      42,
    );
    expect(b.sent.at(-1)).toMatchObject({ method: "secret.check", args: ["q1", "42"] });
    void (b.win.ourkit as { locked: { open: (k: string) => unknown } }).locked.open("letter");
    expect(b.sent.at(-1)).toMatchObject({ method: "locked.open", args: ["letter"] });
    // 뽑기: 후보는 문자열로, 개수를 빼면 1
    const draw = (
      b.win.ourkit as {
        draw: {
          manitto: (k: string) => unknown;
          pick: (k: string, c: unknown, n?: number) => unknown;
          deal: (k: string, c: unknown, r: unknown, w?: unknown) => unknown;
        };
      }
    ).draw;
    void draw.manitto("round1");
    expect(b.sent.at(-1)).toMatchObject({ method: "draw.manitto", args: ["round1"] });
    void draw.pick("lunch", ["짜장", 3]);
    expect(b.sent.at(-1)).toMatchObject({ method: "draw.pick", args: ["lunch", ["짜장", "3"], 1] });
    // 역할 카드: 카드는 문자열로, 단어 목록이 없으면 null
    void draw.deal("g1", ["마피아", 2], "시민");
    expect(b.sent.at(-1)).toMatchObject({
      method: "draw.deal",
      args: ["g1", ["마피아", "2"], "시민", null],
    });
    void draw.deal("g2", ["라이어"], "제시어: {단어}", ["김밥"]);
    expect(b.sent.at(-1)).toMatchObject({
      method: "draw.deal",
      args: ["g2", ["라이어"], "제시어: {단어}", ["김밥"]],
    });
    // JSON 으로 못 바꾸는 값은 보내지 않고 거절
    const cyc: Record<string, unknown> = {};
    cyc.self = cyc;
    await expect(ourkit.collection("votes").add(cyc)).rejects.toMatchObject({
      code: "bad_request",
    });
  });

  it("방: 부모가 준 지금 있는 사람·신호를 전하고(다른 창은 무시), 보내기는 부모에게 맡김", async () => {
    const b = boot();
    type Room = {
      on: (k: string, f: (...a: unknown[]) => void) => () => void;
      send: (d?: unknown) => Promise<unknown>;
    };
    const room = (b.win.ourkit as { room: Room }).room;
    expect(Object.isFrozen(room)).toBe(true);
    const push = (data: Record<string, unknown>, source: unknown = b.win.parent) =>
      b.fire("message", {
        source,
        origin: "https://ourkit.test",
        data: { __ourkit: 1, ...data },
        stopImmediatePropagation() {},
      });
    const people: unknown[] = [];
    const signals: unknown[][] = [];
    room.on("people", (p) => people.push(p));
    const off = room.on("signal", (d, from) => signals.push([d, from]));

    push({ type: "people", people: [{ name: "민지", isMe: true, extra: 1 }, { name: "준호" }] });
    push({ type: "people", people: [] }, {}); // 다른 창
    expect(people).toEqual([
      [
        { name: "민지", isMe: true },
        { name: "준호", isMe: false },
      ],
    ]);
    push({ type: "signal", data: { type: "heart" }, from: { name: "준호", isMe: false } });
    expect(signals).toEqual([[{ type: "heart" }, { name: "준호", isMe: false }]]);
    off();
    push({ type: "signal", data: 1, from: { name: "준호" } });
    expect(signals).toHaveLength(1);

    // 늦게 구독해도 마지막 목록을 바로 받음
    const late = await new Promise((r) => room.on("people", r));
    expect(late).toEqual([
      { name: "민지", isMe: true },
      { name: "준호", isMe: false },
    ]);

    void room.send({ type: "heart" });
    expect(b.sent.at(-1)).toMatchObject({ method: "room.send", args: [{ type: "heart" }] });
    void room.send();
    expect(b.sent.at(-1)).toMatchObject({ method: "room.send", args: [null] });
    expect(() => room.on("chat", () => {})).toThrow();
    expect(() => room.on("people", "x" as never)).toThrow();
  });

  it("localStorage 는 첫 내용을 갖고 시작해 0.5초 모아 부모에게 저장을 맡김, 256KB 를 넘으면 QuotaExceededError", () => {
    vi.useFakeTimers();
    try {
      const b = boot({ best: "12" });
      const ls = b.win.localStorage as Storage;
      expect(ls.getItem("best")).toBe("12");
      expect(ls.length).toBe(1);
      ls.setItem("a", "1");
      ls.b = "2";
      ls.removeItem("best");
      expect(b.sent.filter((m) => m.type === "call")).toHaveLength(0);
      vi.advanceTimersByTime(500);
      const calls = b.sent.filter((m) => m.type === "call");
      expect(calls).toHaveLength(1);
      expect(calls[0]).toMatchObject({ method: "local.set", args: [{ a: "1", b: "2" }] });

      // 한도: 저장 내용 JSON 의 UTF-8 바이트(서버 계산과 같음)
      ls.clear();
      const room = 256 * 1024 - JSON.stringify({ k: "" }).length;
      ls.setItem("k", "x".repeat(room));
      expect(() => ls.setItem("j", "y")).toThrow(
        expect.objectContaining({ name: "QuotaExceededError" }),
      );
      expect(ls.getItem("j")).toBeNull();
      expect(() => ls.setItem("k", "가")).not.toThrow();

      // 화면을 떠날 때는 기다리지 않고 바로 보냄
      b.fire("pagehide", {});
      expect(b.sent.filter((m) => m.type === "call").at(-1)).toMatchObject({
        method: "local.set",
        args: [{ k: "가" }],
      });
      // sessionStorage 는 메모리만(부모에게 보내지 않음)
      const before = b.sent.length;
      (b.win.sessionStorage as Storage).setItem("s", "1");
      vi.advanceTimersByTime(1000);
      expect(b.sent.length).toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });
});
