import { describe, expect, it } from "vitest";
import { createWebCore } from "./core";

const TOKEN = "AAAAAAAAAAAAAAAAAAAAAA";
const INDEX = "<!doctype html><html><head><title>Ourkit</title></head><body></body></html>";

describe("웹 core (런타임 독립)", () => {
  it("파일 시스템 없이 주입한 index·API 호출만으로 OG 를 만듦", async () => {
    const paths: string[] = [];
    const core = createWebCore({
      indexHtml: async () => INDEX,
      requestApi: async (path) => {
        paths.push(path);
        return Response.json({
          title: "우리 퀴즈",
          description: "풀어 봐",
          emoji: "🧩",
          engine: "quiz",
        });
      },
      publicOrigin: "https://ourkit.test/",
    });
    const html = await (await core.request(`/l/${TOKEN}`)).text();
    expect(paths).toEqual([`/v1/public/l/${TOKEN}/preview`]);
    expect(html).toContain(`content="🧩 우리 퀴즈"`);
    expect(html).toContain(`content="https://ourkit.test/l/${TOKEN}"`);
  });

  it("/p 는 공개 페이지 이름과 앱 수로 미리보기", async () => {
    const paths: string[] = [];
    const core = createWebCore({
      indexHtml: async () => INDEX,
      requestApi: async (path) => {
        paths.push(path);
        return Response.json({
          spaceName: "민지의 질문함",
          apps: [
            {
              title: "첫인상",
              description: "답해 줘",
              emoji: "🧩",
              engine: "qna",
              theme: "mint",
              url: "https://ourkit.test/l/x",
            },
          ],
        });
      },
      publicOrigin: "https://ourkit.test",
    });
    const html = await (await core.request(`/p/${TOKEN}`)).text();
    expect(paths).toEqual([`/v1/public/p/${TOKEN}`]);
    expect(html).toContain(`content="민지의 질문함"`);
    expect(html).toContain("앱 1개 · 링크로 누구나 참여할 수 있어요. 🧩 첫인상");
    expect(html).toContain("/og/mint-1f9e9.png");
    expect(html).toContain(`content="noindex"`);
  });

  it("API 가 실패하거나 느리면 기본 문구", async () => {
    const core = createWebCore({
      indexHtml: async () => INDEX,
      requestApi: (_p, init) =>
        new Promise((_, reject) =>
          init.signal?.addEventListener("abort", () => reject(new Error("timeout"))),
        ),
      publicOrigin: "https://ourkit.test",
      timeoutMs: 20,
    });
    const res = await core.request(`/i/${TOKEN}`);
    expect(res.headers.get("cache-control")).toBe("private, max-age=60");
    expect(await res.text()).toContain(`content="Ourkit"`);
  });

  it("/run 은 noindex 와 함께 SPA index, 그 밖의 경로는 어댑터 몫(404)", async () => {
    const core = createWebCore({
      indexHtml: async () => INDEX,
      requestApi: async () => new Response(null, { status: 404 }),
      publicOrigin: "https://ourkit.test",
    });
    const run = await core.request("/run/a/1");
    expect(run.headers.get("x-robots-tag")).toBe("noindex");
    expect(await run.text()).toBe(INDEX);
    expect((await core.request("/s/1")).status).toBe(404);
  });
});
