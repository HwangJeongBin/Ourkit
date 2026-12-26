import { afterEach, describe, expect, it, vi } from "vitest";
import { releaseFromTag } from "../src/lib/release";
import type { Database } from "../src/types";
import { createTestApp } from "./helpers";

/** 배포 버전 ↔ 커밋 연결(docs/incident-pipeline-design.md 8.1) */

describe("releaseFromTag", () => {
  it("git 짧은 sha 태그와 -dirty 를 읽음", () => {
    expect(releaseFromTag("cc657d3", "v-1")).toEqual({ sha: "cc657d3", versionId: "v-1" });
    expect(releaseFromTag("cc657d3-dirty", "v-1").sha).toBe("cc657d3-dirty");
  });

  it("태그가 없거나 모양이 다르면 unknown, 빈 버전 id 는 null", () => {
    expect(releaseFromTag(undefined, undefined)).toEqual({ sha: "unknown", versionId: null });
    expect(releaseFromTag("", "").sha).toBe("unknown");
    expect(releaseFromTag("hotfix please", "v").sha).toBe("unknown");
    expect(releaseFromTag("CC657D3", "v").sha).toBe("unknown");
  });
});

describe("실행 중인 버전 표시", () => {
  afterEach(() => vi.restoreAllMocks());

  it("/health 에 release sha 를 냄. 주입이 없으면 unknown", async () => {
    const t = createTestApp({ deps: { release: { sha: "abc1234", versionId: "ver-1" } } });
    expect(await (await t.app.request("/health")).json()).toEqual({
      ok: true,
      release: "abc1234",
    });
    const bare = createTestApp();
    expect(await (await bare.app.request("/health")).json()).toEqual({
      ok: true,
      release: "unknown",
    });
  });

  it("처리되지 않은 오류는 버전·라우트 틀을 담은 구조화 로그 한 줄로 남고, 응답에는 내부 내용이 없음", async () => {
    const logs: unknown[][] = [];
    vi.spyOn(console, "error").mockImplementation((...a) => void logs.push(a));
    const broken: Database = {
      open: () => ({
        db: new Proxy({} as never, {
          get() {
            throw new Error("connection refused 10.0.0.1:5432");
          },
        }),
        close: async () => {},
      }),
    };
    const t = createTestApp({
      deps: { database: broken, release: { sha: "abc1234", versionId: "ver-1" } },
    });

    const r = await t.app.request("/v1/templates");
    expect(r.status).toBe(500);
    const body = await r.text();
    expect(body).not.toContain("10.0.0.1");

    expect(logs).toHaveLength(1);
    expect(logs[0]).toHaveLength(1);
    expect(logs[0]?.[0]).toMatchObject({
      message: "[api] 처리되지 않은 오류",
      where: "api",
      release: "abc1234",
      versionId: "ver-1",
      method: "GET",
      route: "/v1/templates",
      error: { name: "Error", message: "connection refused 10.0.0.1:5432" },
    });
  });
});
