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

describe("앱 데이터 SDK 표면", () => {
  const page = { records: [], cursor: null, hasMore: false };

  it("멤버: apps.data(appId).collection(name).list 는 멤버 인증으로 보냄", async () => {
    const f = fakeFetch(200, page);
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "bearer", getToken: () => "tok" },
      fetch: f.fn,
    });
    await c.apps.data("app 1").collection("items").list({ after: "c/1", limit: 50 });
    expect(f.calls[0]?.url).toBe(
      "http://api.test/v1/apps/app%201/data/collections/items?after=c%2F1&limit=50",
    );
    expect(f.calls[0]?.init.headers.authorization).toBe("Bearer tok");
  });

  it("링크 참여자 header 모드: 참여 전엔 'new', 참여 후 받은 토큰을 저장해 보내고 멤버 토큰은 보내지 않음", async () => {
    let saved: string | null = null;
    const f = fakeFetch(201, { participantToken: "p".repeat(22), name: "익명 1" });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "bearer", getToken: () => "member-tok" },
      fetch: f.fn,
    });
    const link = c.link("L".repeat(22), {
      kind: "header",
      getToken: () => saved,
      setToken: (t) => {
        saved = t;
      },
    });
    await link.join({});
    expect(f.calls[0]?.init.headers["x-ourkit-participant"]).toBe("new");
    expect(f.calls[0]?.init.headers.authorization).toBeUndefined();
    expect(f.calls[0]?.init.credentials).toBe("omit");
    expect(saved).toBe("p".repeat(22));

    const f2 = fakeFetch(200, page);
    const c2 = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f2.fn,
    });
    const l2 = c2.link("L".repeat(22), {
      kind: "header",
      getToken: () => saved,
      setToken: () => {},
    });
    await l2.data.collection("answers").list();
    expect(f2.calls[0]?.init.headers["x-ourkit-participant"]).toBe("p".repeat(22));
    expect(f2.calls[0]?.init.credentials).toBe("omit");
  });

  it("링크 참여자 cookie 모드(웹): 쿠키를 함께 보냄", async () => {
    const f = fakeFetch(200, page);
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    await c.link("L".repeat(22)).data.collection("answers").list();
    expect(f.calls[0]?.url).toBe(`http://api.test/v1/l/${"L".repeat(22)}/data/collections/answers`);
    expect(f.calls[0]?.init.credentials).toBe("include");
    expect(f.calls[0]?.init.headers["x-ourkit-participant"]).toBeUndefined();
  });

  it("공개 정보(템플릿·링크 미리보기)는 인증 없이 보냄", async () => {
    const f = fakeFetch(200, { title: "t", description: "d", emoji: "✨", engine: "qna" });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "bearer", getToken: () => "tok" },
      fetch: f.fn,
    });
    await c.linkPreview("abc");
    expect(f.calls[0]?.url).toBe("http://api.test/v1/public/l/abc/preview");
    expect(f.calls[0]?.init.headers.authorization).toBeUndefined();
    expect(f.calls[0]?.init.credentials).toBe("omit");
  });
});

describe("HTML 앱 연결 다리 표면", () => {
  it("점수판·local 경로와 순위 방향", async () => {
    const f = fakeFetch(200, { scores: [] });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    const h = c.apps.htmlData("a1");
    await h.scores("반응 속도").top({ n: 5, lowerIsBetter: true });
    await h.scores("x").top();
    expect(f.calls.map((x) => x.url)).toEqual([
      "http://api.test/v1/apps/a1/data/scores/%EB%B0%98%EC%9D%91%20%EC%86%8D%EB%8F%84?n=5&order=asc",
      "http://api.test/v1/apps/a1/data/scores/x",
    ]);

    const f2 = fakeFetch(200, { items: { k: "v" } });
    const c2 = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f2.fn,
    });
    await c2.apps.htmlData("a1").local.set({ k: "v" });
    expect(f2.calls[0]?.init.method).toBe("PUT");
    expect(f2.calls[0]?.url).toBe("http://api.test/v1/apps/a1/data/local");
    expect(JSON.parse(String(f2.calls[0]?.init.body))).toEqual({ items: { k: "v" } });
    // 보통은 keepalive 를 붙이지 않고, 달라고 할 때만(화면을 떠나도 끝까지 보낼 저장)
    expect(f2.calls[0]?.init.keepalive).toBeUndefined();
    await c2.apps.htmlData("a1").local.set({ k: "v" }, { keepalive: true });
    expect(f2.calls[1]?.init.keepalive).toBe(true);
    expect(f2.calls[1]?.init.credentials).toBe("include");
  });

  it("비밀 정답 확인·잠긴 내용 경로", async () => {
    const f = fakeFetch(200, { correct: true });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    expect(await c.apps.htmlData("a1").secret("q1").check("제주도")).toEqual({ correct: true });
    expect(f.calls[0]?.init.method).toBe("POST");
    expect(f.calls[0]?.url).toBe("http://api.test/v1/apps/a1/data/secrets/q1/check");
    expect(JSON.parse(String(f.calls[0]?.init.body))).toEqual({ answer: "제주도" });

    const f2 = fakeFetch(200, { open: false, until: "2027-01-01T00:00:00.000Z", needs: null });
    const c2 = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f2.fn,
    });
    expect((await c2.link("tok").htmlData.locked("letter").open()).open).toBe(false);
    expect(f2.calls[0]?.url).toBe("http://api.test/v1/l/tok/data/locked/letter");
  });

  it("뽑기·마니또·깜짝 숨김 경로", async () => {
    const f = fakeFetch(200, { giveTo: "하니" });
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f.fn,
    });
    expect(await c.apps.htmlData("a1").draws("r1").manitto()).toEqual({ giveTo: "하니" });
    expect(f.calls[0]?.init.method).toBe("POST");
    expect(f.calls[0]?.url).toBe("http://api.test/v1/apps/a1/data/draws/r1/manitto");

    const f2 = fakeFetch(200, { result: ["짜장"] });
    const c2 = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f2.fn,
    });
    await c2
      .link("tok")
      .htmlData.draws("lunch")
      .pick({ candidates: ["짜장", "짬뽕"], count: 1 });
    expect(f2.calls[0]?.url).toBe("http://api.test/v1/l/tok/data/draws/lunch/pick");
    expect(JSON.parse(String(f2.calls[0]?.init.body))).toEqual({
      candidates: ["짜장", "짬뽕"],
      count: 1,
    });

    const f3 = fakeFetch(200, { ok: true });
    const c3 = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: f3.fn,
    });
    await c3.apps.htmlData("a1").draws("r1").reset();
    expect(f3.calls[0]?.init.method).toBe("DELETE");
    expect(f3.calls[0]?.url).toBe("http://api.test/v1/apps/a1/data/draws/r1");
  });
  it("사진: 바이트 그대로 올리고, 바이트와 종류로 받음, 오류는 OurkitApiError", async () => {
    const calls: { url: string; init: FetchInitLike }[] = [];
    let next: { status: number; body?: string; bytes?: Uint8Array; type?: string } = {
      status: 201,
      body: JSON.stringify({ id: "p1" }),
    };
    const fn: FetchLike = async (url, init) => {
      calls.push({ url, init });
      const r = next;
      return {
        ok: r.status < 300,
        status: r.status,
        text: async () => r.body ?? "",
        arrayBuffer: async () => (r.bytes ?? new Uint8Array()).slice().buffer,
        headers: { get: (n: string) => (n === "content-type" ? (r.type ?? null) : null) },
      };
    };
    const c = createOurkitClient({
      baseUrl: "http://api.test",
      auth: { kind: "cookie" },
      fetch: fn,
    });
    const photos = c.apps.htmlData("a1").photos;
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff]);
    await expect(photos.upload(jpeg, "image/jpeg")).resolves.toEqual({ id: "p1" });
    expect(calls[0]?.url).toBe("http://api.test/v1/apps/a1/data/photos");
    expect(calls[0]?.init.body).toBe(jpeg);
    expect(calls[0]?.init.headers["content-type"]).toBe("image/jpeg");

    next = { status: 200, bytes: jpeg, type: "image/jpeg" };
    const got = await photos.get("p1");
    expect([...got.bytes]).toEqual([0xff, 0xd8, 0xff]);
    expect(got.type).toBe("image/jpeg");

    next = {
      status: 403,
      body: JSON.stringify({ error: { code: "forbidden", message: "멤버만" } }),
    };
    const err = await photos.get("p1").catch((e) => e);
    expect(err).toBeInstanceOf(OurkitApiError);
    expect(err.code).toBe("forbidden");
  });
});
