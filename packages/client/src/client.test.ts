import { describe, expect, it } from "vitest";
import { OurkitApiError, createOurkitClient } from "./client";
import type { FetchInitLike, FetchLike } from "./fetch-types";

function fakeFetch(status: number, body: unknown) {
  const calls: { url: string; init: FetchInitLike }[] = [];
  const fn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  };
  return { fn, calls };
}

const me = { id: "6f1c1c1e-1b1a-4c3e-9d1e-2b2b2b2b2b2b", displayName: "민지", avatarUrl: null };

describe("createOurkitClient", () => {
  it("cookie 모드: credentials=include, Authorization 없음, /v1 경로", async () => {
    const f = fakeFetch(200, me);
    const c = createOurkitClient({
      baseUrl: "http://api.test/",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    await expect(c.me.get()).resolves.toEqual(me);
    expect(f.calls[0]?.url).toBe("http://api.test/v1/me");
    expect(f.calls[0]?.init.credentials).toBe("include");
    expect(f.calls[0]?.init.headers.authorization).toBeUndefined();
  });

  it("bearer 모드: 토큰을 헤더로 보내고 쿠키는 보내지 않음", async () => {
    const f = fakeFetch(200, me);
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "bearer", getToken: async () => "tok123" },
      fetch: f.fn,
    });
    await c.me.get();
    expect(f.calls[0]?.init.headers.authorization).toBe("Bearer tok123");
    expect(f.calls[0]?.init.credentials).toBe("omit");
  });

  it("오류 응답을 OurkitApiError 로 바꿈", async () => {
    const f = fakeFetch(404, { error: { code: "not_found", message: "없음" } });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    const err = await c.spaces.get("x").catch((e) => e);
    expect(err).toBeInstanceOf(OurkitApiError);
    expect(err.status).toBe(404);
    expect(err.code).toBe("not_found");
  });

  it("응답이 스키마와 다르면 invalid_response", async () => {
    const f = fakeFetch(200, { nope: true });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    await expect(c.me.get()).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("경로 조각을 인코딩함", async () => {
    const f = fakeFetch(200, { spaces: [] });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    await c.invites.preview("a/b").catch(() => {});
    expect(f.calls[0]?.url).toBe("http://api.test/v1/invites/a%2Fb");
  });

  it("카카오 시작 URL", () => {
    const c = createOurkitClient({ baseUrl: "http://api.test", auth: { kind: "cookie" } });
    expect(c.auth.kakaoStartUrl({ next: "/i/abc", auto: true })).toBe(
      "http://api.test/v1/auth/kakao/start?next=%2Fi%2Fabc&auto=1",
    );
  });
});
