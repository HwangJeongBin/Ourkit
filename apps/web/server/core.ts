import {
  InvitePreview,
  LinkPreview,
  PublicPage,
  RUN_TICKET_PATTERN,
  RunPayload,
  TOKEN_PATTERN,
  isAppOrigin,
} from "@ourkit/schema";
import { Hono } from "hono";
import { DEFAULT_META, type OgMeta, ogImageUrl, renderOg } from "./og";
import { bootstrapScript, injectBootstrap, runErrorPage, runHeaders } from "./run";
import { CSP_HEADER, webCsp } from "./web-csp";

/**
 * 웹의 동적 경로(OG 미리보기, /run noindex). 런타임에 기대는 두 가지는 주입받습니다.
 * - indexHtml: 빌드된 index.html 원문(Node 는 파일, Workers 는 ASSETS 바인딩)
 * - requestApi: API 호출(Node 는 HTTP, Workers 는 같은 Worker 안의 API 앱을 직접 호출)
 * 정적 파일과 그 밖의 SPA 경로는 각 어댑터가 맡습니다.
 */
export interface WebCoreOptions {
  indexHtml: () => Promise<string>;
  /** path 는 /v1/... 형태 */
  requestApi: (path: string, init: RequestInit) => Promise<Response>;
  /** 사용자에게 보이는 웹 주소. 예: https://ourkit.app */
  publicOrigin: string;
  /** 실행 칸을 여는 별도 주소(RUN_ORIGIN). 없으면 같은 주소. 본 화면의 frame-src 를 여기서 만듭니다. */
  runOrigin?: string;
  /** API 미리보기 응답을 기다리는 최대 시간 */
  timeoutMs?: number;
  /** HTML 앱 실행 칸이 API 를 기다리는 최대 시간 */
  runTimeoutMs?: number;
}

interface Parser<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false };
}

/** SPA 경로에 내려 줄 index.html. /run 은 WebView 내부용이라 검색에서 뺍니다. */
export async function spaPage(indexHtml: () => Promise<string>, path: string, runOrigin?: string) {
  const headers: Record<string, string> = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    [CSP_HEADER]: webCsp(runOrigin),
  };
  if (path.startsWith("/run/")) headers["x-robots-tag"] = "noindex";
  return new Response(await indexHtml(), { headers });
}

/** 웹 서버는 DB 에 접근하지 않고 API 의 공개 미리보기만 부릅니다. 실패하면 기본 문구로 내려 줍니다. */
export function createWebCore(opts: WebCoreOptions) {
  const site = opts.publicOrigin.replace(/\/$/, "");
  const defaultImage = ogImageUrl(site, "cream", "✨");

  async function getJson<T>(path: string, schema: Parser<T>): Promise<T | null> {
    try {
      const res = await opts.requestApi(path, {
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

  const page = async (meta: OgMeta, cache: string) =>
    new Response(renderOg(await opts.indexHtml(), meta), {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": cache,
        [CSP_HEADER]: webCsp(opts.runOrigin),
      },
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
      ? {
          title: `${p.emoji} ${p.title}`,
          description: p.description,
          url,
          image: ogImageUrl(site, p.theme, p.emoji),
          noindex: true,
        }
      : { ...DEFAULT_META, url, image: defaultImage, noindex: true };
    // 미리보기 내용이 바뀔 수 있어 짧게만 캐시합니다.
    return page(meta, "public, max-age=60");
  });

  // 공개 공간 대표 페이지(7-4). 대표 그림은 맨 위(가장 최근) 앱의 테마·이모지.
  app.get("/p/:token", async (c) => {
    const token = c.req.param("token");
    const url = `${site}/p/${encodeURIComponent(token)}`;
    const p = TOKEN_PATTERN.test(token) ? await getJson(`/v1/public/p/${token}`, PublicPage) : null;
    const top = p?.apps[0];
    const meta: OgMeta = p
      ? {
          title: p.spaceName,
          description:
            p.apps.length > 0
              ? `앱 ${p.apps.length}개 · 링크로 누구나 참여할 수 있어요. ${p.apps
                  .slice(0, 3)
                  .map((a) => `${a.emoji} ${a.title}`)
                  .join(", ")}`
              : "링크로 누구나 참여하는 앱을 모아 두는 곳이에요.",
          url,
          image: top ? ogImageUrl(site, top.theme, top.emoji) : defaultImage,
          noindex: true,
        }
      : { ...DEFAULT_META, url, image: defaultImage, noindex: true };
    return page(meta, "public, max-age=60");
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
          image: ogImageUrl(site, "cream", "💌"),
          noindex: true,
        }
      : { ...DEFAULT_META, url, image: defaultImage, noindex: true };
    return page(meta, "private, max-age=60");
  });

  // HTML 앱 실행 칸(2단계). API 에서 실행 표로 HTML 을 읽어 연결 코드를 넣고 격리 헤더와 함께 내보냅니다.
  // 앱(4-2)은 화면 출처가 https://localhost 등이라 ?parent= 로 알려 줍니다. 정해 둔 앱 출처만 받습니다.
  app.get("/run/h/:ticket", async (c) => {
    const ticket = c.req.param("ticket");
    const asked = c.req.query("parent");
    const parentOrigin = isAppOrigin(asked) ? asked : site;
    const fail = (kind: "expired" | "failed", status: 404 | 502) =>
      new Response(runErrorPage(kind, parentOrigin), { status, headers: runHeaders() });
    if (!RUN_TICKET_PATTERN.test(ticket)) return fail("expired", 404);
    let res: Response;
    try {
      res = await opts.requestApi(`/v1/run/${ticket}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(opts.runTimeoutMs ?? 10_000),
      });
    } catch {
      return fail("failed", 502);
    }
    if (res.status === 404) return fail("expired", 404);
    const parsed = res.ok ? RunPayload.safeParse(await res.json().catch(() => null)) : null;
    if (!parsed?.success) return fail("failed", 502);
    const script = bootstrapScript({
      title: parsed.data.title,
      parentOrigin,
      local: parsed.data.local,
    });
    return new Response(injectBootstrap(parsed.data.html, script), { headers: runHeaders() });
  });

  app.get("/run/*", (c) => spaPage(opts.indexHtml, c.req.path, opts.runOrigin));

  return app;
}
