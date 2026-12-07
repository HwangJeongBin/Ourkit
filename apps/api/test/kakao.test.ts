import { createHash, randomBytes } from "node:crypto";
import { LOGIN_TICKET_TTL_MS } from "@ourkit/schema";
import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  type KakaoClient,
  type KakaoProfile,
  createKakaoClient,
  isKakaoInApp,
} from "../src/auth/kakao";
import { authIdentities, sessions, tickets, users } from "../src/db/schema";
import { safeNext } from "../src/routes/auth";
import { issueTicket } from "../src/services/tickets";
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

/** 앱 쪽에서 만드는 PKCE 짝 */
function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

const APP_ORIGIN = "https://localhost";

describe("카카오 로그인 (앱 복귀, 4-2)", () => {
  type T = ReturnType<typeof createTestApp>;

  /** 시스템 브라우저에서 start → 카카오 → callback 까지. ourkit://auth 주소를 돌려줍니다. */
  async function browserLogin(t: T, challenge: string, next = "%2Fs%2Fabc") {
    const { saved, cookie } = await start(t, `?client=app&challenge=${challenge}&next=${next}`);
    const r = await callback(t, cookie, `code=c1&state=${saved.state}`);
    expect(r.status).toBe(302);
    expect(cookieFrom(r, "ok_session")).toBeNull();
    return new URL(r.headers.get("location") ?? "");
  }

  const exchange = (t: T, body: unknown, origin = APP_ORIGIN) =>
    call(t, null, "POST", "/v1/auth/app-login", body, { origin });

  it("start: challenge 가 없거나 형식이 틀리면 400", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    expect((await t.app.request("/v1/auth/kakao/start?client=app")).status).toBe(400);
    expect((await t.app.request("/v1/auth/kakao/start?client=app&challenge=short")).status).toBe(
      400,
    );
  });

  it("콜백은 쿠키 대신 ourkit://auth?ticket= 로, 앱이 verifier 로 바꾸면 Bearer 토큰", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { verifier, challenge } = pkce();
    const loc = await browserLogin(t, challenge);
    expect(`${loc.protocol}//${loc.host}${loc.pathname}`).toBe("ourkit://auth");
    expect(loc.searchParams.get("next")).toBe("/s/abc");
    const ticket = loc.searchParams.get("ticket") ?? "";
    expect(ticket).toMatch(/^[A-Za-z0-9_-]{22}$/);

    // 원문은 저장하지 않음
    const rows = await db.select().from(tickets);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).not.toBe(ticket);
    expect(rows[0]?.purpose).toBe("login");

    const r = await exchange(t, { ticket, verifier });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.user.displayName).toBe("카카오민지");
    expect(typeof r.body.sessionToken).toBe("string");
    expect(r.res.headers.getSetCookie()).toEqual([]);
    const me = await call(t, null, "GET", "/v1/me", undefined, {
      authorization: `Bearer ${r.body.sessionToken}`,
    });
    expect(me.status).toBe(200);
    const [s] = await db.select().from(sessions).where(eq(sessions.userId, me.body.id));
    expect(s?.client).toBe("app");

    // 한 번 쓰면 끝
    const again = await exchange(t, { ticket, verifier });
    expect(again.status).toBe(401);
    expect(again.body.error.code).toBe("ticket_invalid");
  });

  it("verifier 가 틀리면 401 이고 표는 버려짐(가로챈 표로는 못 씀)", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { verifier, challenge } = pkce();
    const ticket = (await browserLogin(t, challenge)).searchParams.get("ticket") ?? "";
    expect((await exchange(t, { ticket, verifier: pkce().verifier })).status).toBe(401);
    expect((await exchange(t, { ticket, verifier })).status).toBe(401);
  });

  it("60초가 지나면 401, 형식이 틀리면 400", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { verifier, challenge } = pkce();
    const ticket = (await browserLogin(t, challenge)).searchParams.get("ticket") ?? "";
    t.clock.advanceMs(LOGIN_TICKET_TTL_MS);
    expect((await exchange(t, { ticket, verifier })).status).toBe(401);
    expect((await exchange(t, { ticket: "", verifier })).status).toBe(400);
    expect((await exchange(t, { ticket, verifier: "x" })).status).toBe(400);
    expect((await exchange(t, { ticket, verifier, extra: 1 })).status).toBe(400);
  });

  it("다른 용도(실시간) 표로는 로그인 못 함", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { verifier, challenge } = pkce();
    await browserLogin(t, challenge);
    const [u] = await db.select().from(users);
    const { ticket } = await issueTicket(db, {
      purpose: "live",
      appId: null,
      payload: { userId: u?.id, challenge },
      now: t.clock.now(),
      ttlMs: LOGIN_TICKET_TTL_MS,
    });
    expect((await exchange(t, { ticket, verifier })).status).toBe(401);
  });

  it("허용되지 않은 출처에서 바꾸려 하면 403", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { verifier, challenge } = pkce();
    const ticket = (await browserLogin(t, challenge)).searchParams.get("ticket") ?? "";
    expect((await exchange(t, { ticket, verifier }, "capacitor://evil")).status).toBe(403);
  });

  it("카카오 거부·실패도 앱으로 돌려보냄", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const { saved, cookie } = await start(t, `?client=app&challenge=${pkce().challenge}`);
    const r = await callback(t, cookie, `error=access_denied&state=${saved.state}`);
    expect(r.headers.get("location")).toBe("ourkit://auth?error=kakao_denied&next=%2F");
  });

  it("탈퇴하면 아직 안 쓴 로그인 표도 버려짐", async () => {
    const t = createTestApp({ kakao: fakeKakao(PROFILE).client });
    const a = pkce();
    const t1 = (await browserLogin(t, a.challenge)).searchParams.get("ticket") ?? "";
    const token = (await exchange(t, { ticket: t1, verifier: a.verifier })).body.sessionToken;
    const b = pkce();
    const t2 = (await browserLogin(t, b.challenge)).searchParams.get("ticket") ?? "";
    const del = await call(
      t,
      null,
      "DELETE",
      "/v1/me",
      { confirm: true },
      {
        authorization: `Bearer ${token}`,
      },
    );
    expect(del.status).toBe(200);
    expect((await exchange(t, { ticket: t2, verifier: b.verifier })).status).toBe(401);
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
