import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { InvitePreview, LinkPreview, TOKEN_PATTERN } from "@ourkit/schema";
import { Hono } from "hono";
import { type OgMeta, renderOg } from "./og";

export interface WebServerOptions {
  /** vite build 결과 폴더 */
  distDir: string;
  /** API 주소(서버끼리 호출). 예: http://localhost:8787 */
  apiOrigin: string;
  /** 사용자에게 보이는 웹 주소. 예: https://ourkit.app */
  publicOrigin: string;
  fetch?: typeof fetch;
  /** API 미리보기 응답을 기다리는 최대 시간 */
  timeoutMs?: number;
}

interface Parser<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false };
}

const DEFAULT_META = {
  title: "Ourkit",
  description: "친구·커플이 템플릿으로 만드는 작은 앱",
};

/**
 * 운영용 웹 서버: 빌드된 SPA 를 내려 주고, 공유 링크(/l)·초대(/i)는 카카오톡·SNS 미리보기용 OG 태그를 넣어 줍니다.
 * DB 에는 접근하지 않고 API 의 공개 미리보기만 부릅니다. 실패하면 기본 문구로 내려 줍니다.
 */
export function createWebServer(opts: WebServerOptions) {
  const doFetch = opts.fetch ?? fetch;
  const api = opts.apiOrigin.replace(/\/$/, "");
  const site = opts.publicOrigin.replace(/\/$/, "");
  let indexHtml: Promise<string> | null = null;
  const index = () => {
    indexHtml ??= readFile(join(opts.distDir, "index.html"), "utf8");
    return indexHtml;
  };

  async function getJson<T>(path: string, schema: Parser<T>): Promise<T | null> {
    try {
      const res = await doFetch(`${api}${path}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(opts.timeoutMs ?? 1500),
      });
      if (!res.ok) return null;
      const parsed = schema.safeParse(await res.json());
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  const html = async (meta: OgMeta | null) => {
    const base = await index();
    return meta ? renderOg(base, meta) : base;
  };
  const page = (body: string, cache = "no-cache") =>
    new Response(body, {
      headers: { "content-type": "text/html; charset=utf-8", "cache-control": cache },
    });

  const app = new Hono();

  app.get("/healthz", (c) => c.text("ok"));

  app.get("/l/:token", async (c) => {
    const token = c.req.param("token");
    const url = `${site}/l/${encodeURIComponent(token)}`;
    const p = TOKEN_PATTERN.test(token)
      ? await getJson(`/v1/public/l/${token}/preview`, LinkPreview)
      : null;
    const meta: OgMeta = p
      ? { title: `${p.emoji} ${p.title}`, description: p.description, url, noindex: true }
      : { ...DEFAULT_META, url, noindex: true };
    // 미리보기 내용이 바뀔 수 있어 짧게만 캐시합니다.
    return page(await html(meta), "public, max-age=60");
  });

  app.get("/i/:token", async (c) => {
    const token = c.req.param("token");
    const url = `${site}/i/${encodeURIComponent(token)}`;
    const p = TOKEN_PATTERN.test(token)
      ? await getJson(`/v1/invites/${token}`, InvitePreview)
      : null;
    const meta: OgMeta = p
      ? {
          title: `💌 ${p.spaceName}에 초대받았어요`,
          description: `${p.invitedBy}님이 Ourkit 공간에 초대했어요. (${p.memberCount}/${p.maxMembers}명)`,
          url,
          noindex: true,
        }
      : { ...DEFAULT_META, url, noindex: true };
    return page(await html(meta), "private, max-age=60");
  });

  // 해시가 붙은 빌드 파일은 오래 캐시
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.res.headers.set("cache-control", "public, max-age=31536000, immutable");
  });
  app.use("/assets/*", serveStatic({ root: opts.distDir }));
  app.use("*", serveStatic({ root: opts.distDir, index: "__no_index__" }));

  // 나머지는 SPA 경로
  app.get("*", async (c) => {
    if (c.req.path.startsWith("/run/")) c.header("x-robots-tag", "noindex");
    return c.html(await html(null), 200, { "cache-control": "no-cache" });
  });

  return app;
}
