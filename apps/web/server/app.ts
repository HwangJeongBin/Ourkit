import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createWebCore, spaPage } from "./core";
import { withWebCsp } from "./web-csp";

export interface WebServerOptions {
  /** vite build 결과 폴더 */
  distDir: string;
  /** API 주소(서버끼리 호출). 예: http://localhost:8787 */
  apiOrigin: string;
  /** 사용자에게 보이는 웹 주소. 예: https://ourkit.app */
  publicOrigin: string;
  /** 실행 칸을 여는 별도 주소. 화면을 빌드할 때의 VITE_RUN_ORIGIN 과 같은 값. 없으면 같은 주소 */
  runOrigin?: string;
  fetch?: typeof fetch;
  /** API 미리보기 응답을 기다리는 최대 시간 */
  timeoutMs?: number;
}

/**
 * Node 용 웹 서버 어댑터: 빌드 폴더에서 정적 파일과 index.html 을 읽고, API 는 HTTP 로 부릅니다.
 * (Cloudflare Workers 는 apps/worker 가 같은 createWebCore 를 씁니다.)
 */
export function createWebServer(opts: WebServerOptions) {
  const doFetch = opts.fetch ?? fetch;
  const api = opts.apiOrigin.replace(/\/$/, "");
  let cached: Promise<string> | null = null;
  const indexHtml = () => {
    cached ??= readFile(join(opts.distDir, "index.html"), "utf8");
    return cached;
  };

  const app = new Hono();
  app.route(
    "/",
    createWebCore({
      indexHtml,
      requestApi: (path, init) => doFetch(`${api}${path}`, init),
      publicOrigin: opts.publicOrigin,
      runOrigin: opts.runOrigin,
      timeoutMs: opts.timeoutMs,
    }),
  );

  // 해시가 붙은 빌드 파일은 오래 캐시(Workers 는 public/_headers 로 같은 헤더를 붙입니다)
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.res.headers.set("cache-control", "public, max-age=31536000, immutable");
  });
  app.use("/assets/*", serveStatic({ root: opts.distDir }));
  app.get("/_headers", (c) => c.notFound()); // Workers 설정 파일이라 내려 주지 않음
  // /index.html 을 바로 열면 정적 파일로 나가므로 여기서도 HTML 에 CSP 를 붙입니다.
  app.use("*", async (c, next) => {
    await next();
    c.res = withWebCsp(c.res, opts.runOrigin);
  });
  app.use("*", serveStatic({ root: opts.distDir, index: "__no_index__" }));

  // 나머지는 SPA 경로
  app.get("*", (c) => spaPage(indexHtml, c.req.path, opts.runOrigin));

  return app;
}
