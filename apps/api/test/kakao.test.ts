import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type KakaoClient,
  type KakaoProfile,
  createKakaoClient,
  isKakaoInApp,
} from "../src/auth/kakao";
import { authIdentities, users } from "../src/db/schema";
import { safeNext } from "../src/routes/auth";
import { WEB, call, cookieFrom, createTestApp, db } from "./helpers";

function fakeKakao(profile: KakaoProfile, opts: { failExchange?: boolean } = {}) {
  const calls = {
    authorize: [] as { state: string; promptNone: boolean }[],
    codes: [] as string[],
  };
  const client: KakaoClient = {
    authorizeUrl(p) {
      calls.authorize.push(p);
      return `https://kauth.fake/authorize?state=${p.state}${p.promptNone ? "&prompt=none" : ""}`;
    },
    async exchangeCode(code) {
      calls.codes.push(code);
      if (opts.failExchange) throw new Error("boom");
      return { accessToken: `at-${code}` };
    },
    async getProfile() {
      return profile;
    },
  };
  return { client, calls };
}

const PROFILE: KakaoProfile = {
  id: "123456789",
  nickname: "카카오민지",
  profileImageUrl: "https://k.img/a.jpg",
};

/** start 를 호출해 state 쿠키를 받고, 콜백에 넘길 state 를 돌려줍니다. */
async function start(t: ReturnType<typeof createTestApp>, query = "") {
  const res = await t.app.request(`/v1/auth/kakao/start${query}`);
  expect(res.status).toBe(302);
  const raw = cookieFrom(res, "ok_oauth_state");
  expect(raw).toBeTruthy();
  const saved = JSON.parse(raw ?? "{}") as { state: string; next: string };
  return { res, saved, cookie: `ok_oauth_state=${encodeURIComponent(raw ?? "")}` };
}

async function callback(t: ReturnType<typeof createTestApp>, cookie: string | null, query: string) {
  return t.app.request(`/v1/auth/kakao/callback?${query}`, {
    headers: cookie ? { cookie } : {},
  });
}

describe("카카오 로그인 (웹)", () => {
  it("start: state 를 쿠키에 저장하고 카카오로 리다이렉트", async () => {
    const k = fakeKakao(PROFILE);
    const t = createTestApp({ kakao: k.client });
    const { res, saved } = await start(t, "?next=%2Fi%2Fabc");
    expect(saved.next).toBe("/i/abc");
    expect(saved.state).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(res.headers.get("location")).toBe(`https://kauth.fake/authorize?state=${saved.state}`);
    expect(k.calls.authorize[0]?.promptNone).toBe(false);
  });

  it("start: auto=1 이면 prompt=none (카카오톡 인앱 자동 로그인)", async () => {
    const k = fakeKakao(PROFILE);
    const t = createTestApp({ kakao: k.client });
    await start(t, "?auto=1");
    expect(k.calls.authorize[0]?.promptNone).toBe(true);
  });

  it("start: 외부 주소 next 는 '/' 로 바꿈 (오픈 리다이렉트 방지)", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { saved } = await start(t, "?next=%2F%2Fevil.com");
    expect(saved.next).toBe("/");
  });

  it("callback: state 불일치 → 400", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { cookie } = await start(t);
    const r = await callback(t, cookie, "code=c1&state=wrong");
    expect(r.status).toBe(400);
  });

  it("callback: state 쿠키 없음 → 400", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { saved } = await start(t);
    const r = await callback(t, null, `code=c1&state=${saved.state}`);
    expect(r.status).toBe(400);
  });

  it("callback 성공: 세션 쿠키, 사용자·로그인 수단·1인 공간 생성, next 로 리다이렉트", async () => {
    const k = fakeKakao(PROFILE);
    const t = createTestApp({ kakao: k.client });
    const { saved, cookie } = await start(t, "?next=%2Fi%2Fabc");
    const r = await callback(t, cookie, `code=c1&state=${saved.state}`);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(`${WEB}/i/abc`);
    expect(k.calls.codes).toEqual(["c1"]);

    const session = cookieFrom(r, "ok_session");
    expect(session).toBeTruthy();
    const setCookie = r.headers.getSetCookie().find((l) => l.startsWith("ok_session="));
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const me = await call(t, null, "GET", "/v1/me", undefined, { cookie: `ok_session=${session}` });
    expect(me.body).toMatchObject({ displayName: "카카오민지", avatarUrl: "https://k.img/a.jpg" });
    const spaces = await call(t, null, "GET", "/v1/spaces", undefined, {
      cookie: `ok_session=${session}`,
    });
    expect(spaces.body.spaces).toHaveLength(1);
    expect(spaces.body.spaces[0].name).toBe("내 공간");
  });

  it("같은 카카오 계정으로 다시 로그인하면 같은 사용자, 공간 중복 생성 없음", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    for (const code of ["c1", "c2"]) {
      const { saved, cookie } = await start(t);
      expect((await callback(t, cookie, `code=${code}&state=${saved.state}`)).status).toBe(302);
    }
    const [u] = await db.select({ n: count() }).from(users);
    expect(u?.n).toBe(1);
    const [i] = await db
      .select({ n: count() })
      .from(authIdentities)
      .where(eq(authIdentities.provider, "kakao"));
    expect(i?.n).toBe(1);
  });

  it("자동 로그인 실패(consent_required) → 로그인 화면으로, 원래 가려던 곳 유지", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { saved, cookie } = await start(t, "?next=%2Fi%2Fabc&auto=1");
    const r = await callback(t, cookie, `error=consent_required&state=${saved.state}`);
    expect(r.status).toBe(302);
    expect(r.headers.get("location")).toBe(`${WEB}/login?next=%2Fi%2Fabc&error=auto_login_failed`);
    expect(cookieFrom(r, "ok_session")).toBeNull();
  });

  it("카카오 토큰 교환 실패 → 로그인 화면으로 (kakao_failed)", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE, { failExchange: true }).client });
    const { saved, cookie } = await start(t);
    const r = await callback(t, cookie, `code=c1&state=${saved.state}`);
    expect(r.headers.get("location")).toBe(`${WEB}/login?next=%2F&error=kakao_failed`);
  });

  it("카카오 키가 없으면 503", async () => {
    const t = createTestApp({ kakao: null });
    const r = await t.app.request("/v1/auth/kakao/start");
    expect(r.status).toBe(503);
  });
});

describe("safeNext", () => {
  it.each([
    [undefined, "/"],
    ["", "/"],
    ["/s/abc", "/s/abc"],
    ["/i/abc?x=1", "/i/abc?x=1"],
    ["//evil.com", "/"],
    ["/\\evil.com", "/"],
    ["https://evil.com", "/"],
    ["javascript:alert(1)", "/"],
    ["/ok\nSet-Cookie:x", "/"],
  ])("%s → %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });
});

describe("isKakaoInApp", () => {
  it("UA 에 KAKAOTALK 이 있으면 true", () => {
    expect(
      isKakaoInApp(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 KAKAOTALK 10.4.5",
      ),
    ).toBe(true);
    expect(isKakaoInApp("Mozilla/5.0 (iPhone) Safari/604.1")).toBe(false);
    expect(isKakaoInApp(undefined)).toBe(false);
  });
});

describe("createKakaoClient (실제 구현, 가짜 fetch)", () => {
  const cfg = {
    restApiKey: "REST",
    clientSecret: "SECRET",
    redirectUri: "http://localhost:8787/v1/auth/kakao/callback",
  };

  it("authorize URL 형식", () => {
    const c = createKakaoClient(cfg, fetch);
    const u = new URL(c.authorizeUrl({ state: "st", promptNone: true }));
    expect(u.origin + u.pathname).toBe("https://kauth.kakao.com/oauth/authorize");
    expect(Object.fromEntries(u.searchParams)).toEqual({
      client_id: "REST",
      redirect_uri: cfg.redirectUri,
      response_type: "code",
      state: "st",
      prompt: "none",
    });
  });

  it("토큰 요청은 form 형식, client_secret 포함 / 사용자 정보 파싱", async () => {
    const seen: { url: string; init?: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init?: RequestInit) => {
      seen.push({ url, init });
      if (url.endsWith("/oauth/token")) {
        return new Response(JSON.stringify({ access_token: "AT" }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: 42,
          kakao_account: {
            profile: {
              nickname: "닉",
              thumbnail_image_url: "https://t",
              profile_image_url: "https://p",
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    const c = createKakaoClient(cfg, fakeFetch);
    expect(await c.exchangeCode("CODE")).toEqual({ accessToken: "AT" });
    const body = new URLSearchParams(String(seen[0]?.init?.body));
    expect(Object.fromEntries(body)).toEqual({
      grant_type: "authorization_code",
      client_id: "REST",
      redirect_uri: cfg.redirectUri,
      code: "CODE",
      client_secret: "SECRET",
    });
    expect(await c.getProfile("AT")).toEqual({
      id: "42",
      nickname: "닉",
      profileImageUrl: "https://t",
    });
    expect(seen[1]?.url).toBe("https://kapi.kakao.com/v2/user/me");
    expect((seen[1]?.init?.headers as Record<string, string>).authorization).toBe("Bearer AT");
  });
});
