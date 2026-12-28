import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createWebServer } from "./app";
import { createWebCore } from "./core";
import { runCsp } from "./run";
import { webCsp, withWebCsp } from "./web-csp";

const RUN = "https://run.ourkit.test";
const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA";
const TICKET = `${"a".repeat(40)}.${"b".repeat(43)}`;
const HTML = "<!doctype html><html><head><title>Ourkit</title></head><body></body></html>";
const csp = (r: Response) => r.headers.get("content-security-policy");

const dist = mkdtempSync(join(tmpdir(), "ourkit-csp-"));
writeFileSync(join(dist, "index.html"), HTML);
mkdirSync(join(dist, "assets"));
writeFileSync(join(dist, "assets", "app.js"), "1");

describe("본 화면 CSP(frame-src)", () => {
  it("실행 주소의 출처만 허용하고, 실행 주소가 없으면 'self'", () => {
    expect(webCsp(RUN)).toBe(`frame-src ${RUN}`);
    expect(webCsp(`${RUN}/some/path`)).toBe(`frame-src ${RUN}`);
    expect(webCsp()).toBe("frame-src 'self'");
    expect(webCsp("")).toBe("frame-src 'self'");
  });

  it("본 화면 HTML 을 내는 모든 경로에 붙음", async () => {
    for (const [runOrigin, want] of [
      [RUN, `frame-src ${RUN}`],
      [undefined, "frame-src 'self'"],
    ] as const) {
      const app = createWebServer({
        distDir: dist,
        apiOrigin: "http://api.test",
        publicOrigin: "https://ourkit.test",
        runOrigin,
        fetch: (async () => new Response("{}", { status: 404 })) as typeof fetch,
      });
      const paths = ["/", "/index.html", "/s/1", "/a/1", "/run/a/1", "/assets/none"];
      for (const p of [...paths, `/l/${TOKEN}`, `/p/${TOKEN}`, `/i/${TOKEN}`]) {
        const res = await app.request(p);
        expect(await res.text(), p).toContain("<title>");
        expect(csp(res), p).toBe(want);
      }
      expect(csp(await app.request("/assets/app.js"))).toBeNull();
      expect(csp(await app.request("/healthz"))).toBeNull();
    }
  });

  it("실행 칸(/run/h) 응답은 성공·만료 모두 runCsp 그대로", async () => {
    const core = (res: () => Response) =>
      createWebCore({
        indexHtml: async () => HTML,
        requestApi: async () => res(),
        publicOrigin: "https://ourkit.test",
        runOrigin: RUN,
      });
    const ok = await core(() =>
      Response.json({ title: "t", html: "<p>x</p>", local: null }),
    ).request(`/run/h/${TICKET}`);
    expect(ok.status).toBe(200);
    expect(csp(ok)).toBe(runCsp());
    const expired = await core(() => new Response(null, { status: 404 })).request("/run/h/x");
    expect(csp(expired)).toBe(runCsp());
  });

  it("withWebCsp: HTML 에만 붙이고 상태·다른 헤더는 그대로, HTML 이 아니면 손대지 않음", async () => {
    const html = withWebCsp(
      new Response(HTML, { headers: { "content-type": "text/html; charset=utf-8", etag: '"1"' } }),
      RUN,
    );
    expect(csp(html)).toBe(`frame-src ${RUN}`);
    expect(html.headers.get("etag")).toBe('"1"');
    expect(await html.text()).toBe(HTML);
    const cached = withWebCsp(
      new Response(null, { status: 304, headers: { "content-type": "text/html" } }),
      RUN,
    );
    expect(cached.status).toBe(304);
    const png = new Response("x", { headers: { "content-type": "image/png" } });
    expect(withWebCsp(png, RUN)).toBe(png);
  });
});
