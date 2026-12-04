import { describe, expect, it } from "vitest";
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
      return Response.json({ title: "우리 게임", html: USER_HTML });
    }).request(`/run/h/${TICKET}`);
    expect(paths).toEqual([`/v1/run/${TICKET}`]);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-security-policy")).toBe(runCsp());
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    expect(html.startsWith("<!doctype html>")).toBe(true);
    const boot = html.indexOf('install("localStorage")');
    expect(boot).toBeGreaterThan(html.indexOf("<head>"));
    expect(boot).toBeLessThan(html.indexOf("window.mine = 1"));
    // 부모 출처로만 메시지를 보냄
    expect(html).toContain('"parentOrigin":"https://ourkit.test"');
    // 이미 viewport 가 있으면 더 넣지 않음
    expect(html.match(/name="viewport"/g)).toHaveLength(1);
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
    expect(res.headers.get("content-security-policy")).toBeNull();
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
