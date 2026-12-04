import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES } from "@ourkit/tokens";
import { describe, expect, it } from "vitest";
import { createWebServer } from "./app";
import { OG_EMOJIS, emojiSlug, escapeHtml, homeOgHtml, ogImageFile, renderOg } from "./og";

const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA";
const dist = mkdtempSync(join(tmpdir(), "ourkit-web-"));
writeFileSync(
  join(dist, "index.html"),
  `<!doctype html><html><head><meta name="description" content="기본" /><title>Ourkit</title></head><body><div id="root"></div></body></html>`,
);
mkdirSync(join(dist, "assets"));
writeFileSync(join(dist, "assets", "app-abc.js"), "console.log(1)");

function server(responses: Record<string, { status: number; body: unknown }>) {
  const calls: string[] = [];
  const fakeFetch = (async (url: string) => {
    calls.push(url);
    const r = responses[url.replace("http://api.test", "")];
    if (!r) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(r.body), { status: r.status });
  }) as typeof fetch;
  const app = createWebServer({
    distDir: dist,
    apiOrigin: "http://api.test",
    publicOrigin: "https://ourkit.test",
    fetch: fakeFetch,
  });
  return { app, calls };
}

describe("웹 서버 OG", () => {
  it("공유 링크: API 미리보기로 제목·설명을 넣고 HTML 을 이스케이프", async () => {
    const { app } = server({
      [`/v1/public/l/${TOKEN}/preview`]: {
        status: 200,
        body: {
          title: '<script>alert("x")</script>',
          description: "답해 주세요 & 고마워요",
          emoji: "🐰",
          engine: "qna",
          theme: "mint",
        },
      },
    });
    const res = await app.request(`/l/${TOKEN}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain("<script>alert");
    expect(html).toContain(
      `<meta property="og:title" content="🐰 &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;" />`,
    );
    expect(html).toContain(`content="답해 주세요 &amp; 고마워요"`);
    expect(html).toContain(`<meta property="og:url" content="https://ourkit.test/l/${TOKEN}" />`);
    expect(html).toContain(`<meta name="robots" content="noindex" />`);
    expect(html).toContain(
      `<meta property="og:image" content="https://ourkit.test/og/mint-1f430.png?v=1" />`,
    );
    expect(html).toContain(`<meta property="og:image:width" content="1200" />`);
    expect(html).toContain(`<meta name="twitter:card" content="summary_large_image" />`);
    // 기본 description 은 하나만 남음
    expect(html.match(/name="description"/g)).toHaveLength(1);
    expect(html).toContain(`<div id="root">`);
  });

  it("꺼진 링크·잘못된 토큰이면 기본 문구, 잘못된 토큰은 API 를 부르지 않음", async () => {
    const { app, calls } = server({});
    const off = await (await app.request(`/l/${TOKEN}`)).text();
    expect(off).toContain(`<meta property="og:title" content="Ourkit" />`);
    expect(off).toContain(`content="https://ourkit.test/og/cream-2728.png?v=1"`);
    const bad = await app.request("/l/..%2F..%2Fv1%2Fme");
    expect(bad.status).toBe(200);
    expect(calls).toEqual([`http://api.test/v1/public/l/${TOKEN}/preview`]);
  });

  it("초대 링크: 공간 이름과 초대한 사람", async () => {
    const { app } = server({
      [`/v1/invites/${TOKEN}`]: {
        status: 200,
        body: {
          spaceName: "우리 둘",
          memberCount: 1,
          maxMembers: 10,
          invitedBy: "민지",
          expiresAt: new Date().toISOString(),
        },
      },
    });
    const html = await (await app.request(`/i/${TOKEN}`)).text();
    expect(html).toContain("💌 우리 둘에 초대받았어요");
    expect(html).toContain("민지님이 Ourkit 공간에 초대했어요.");
  });

  it("빌드 파일은 오래 캐시, 나머지 경로는 SPA index", async () => {
    const { app } = server({});
    const js = await app.request("/assets/app-abc.js");
    expect(js.status).toBe(200);
    expect(js.headers.get("cache-control")).toContain("immutable");
    const spa = await app.request("/s/123");
    expect(spa.status).toBe(200);
    expect(await spa.text()).toContain("<title>Ourkit</title>");
    const run = await app.request("/run/a/123");
    expect(run.headers.get("x-robots-tag")).toBe("noindex");
  });

  it("OG 이미지: 목록에 없는 이모지는 ✨, 모르는 테마는 크림", async () => {
    const { app } = server({
      [`/v1/public/l/${TOKEN}/preview`]: {
        status: 200,
        body: { title: "t", description: "d", emoji: "🦄", engine: "quiz", theme: "unknown" },
      },
    });
    const html = await (await app.request(`/l/${TOKEN}`)).text();
    expect(html).toContain(`content="https://ourkit.test/og/cream-2728.png?v=1"`);
    expect(html).toContain(`<meta property="og:title" content="🦄 t" />`);
  });

  it("OG 이미지: 모든 테마 × 이모지 조합의 파일이 public/og 에 있음(scripts/og-images.ts)", () => {
    expect(emojiSlug("☕️")).toBe("2615");
    const publicDir = fileURLToPath(new URL("../public", import.meta.url));
    const missing = THEMES.flatMap((t) => OG_EMOJIS.map((e) => ogImageFile(t.id, e))).filter(
      (f) => !existsSync(join(publicDir, f)),
    );
    expect(missing).toEqual([]);
  });

  it("홈 OG 는 빌드 때 넣고, 공유 링크 페이지는 그 태그를 지우고 자기 태그만 넣음(중복 없음)", () => {
    const raw = `<html><head><meta name="description" content="x" />
<title>Ourkit</title></head></html>`;
    const home = homeOgHtml(raw, "https://ourkit.test/");
    expect(home).toContain(`<meta property="og:url" content="https://ourkit.test/" />`);
    expect(home).toContain(`content="https://ourkit.test/og/cream-2728.png?v=1"`);
    expect(home.match(/name="description"/g)).toHaveLength(1);

    const link = renderOg(home, {
      title: "퀴즈",
      description: "풀어 봐",
      url: "https://ourkit.test/l/abc",
      image: "https://ourkit.test/og/mint-1f430.png?v=1",
      noindex: true,
    });
    for (const tag of ["og:title", "og:url", "og:image", "og:image:width", "twitter:card"]) {
      expect(link.match(new RegExp(`(property|name)="${tag}"`, "g")), tag).toHaveLength(1);
    }
    expect(link.match(/<title>/g)).toHaveLength(1);
    expect(link.match(/name="description"/g)).toHaveLength(1);
    expect(link).toContain(`content="https://ourkit.test/l/abc"`);
    expect(link).not.toContain("cream-2728");
  });

  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;",
    );
  });
});
