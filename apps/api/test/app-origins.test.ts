import { describe, expect, it } from "vitest";
import { APP_ORIGINS, loadConfig } from "../src/config";
import { joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { API, WEB, call, createTestApp, login } from "./helpers";

/**
 * 앱 화면(Capacitor) 출처(4-1, 설계 stage4 2장): iOS capacitor://localhost, Android https://localhost.
 * 앱은 Bearer·참여자 헤더만 쓰므로 CORS 는 credentials 없이 허용하고, 그 출처에서 온 쿠키는 보지 않습니다.
 */
const IOS = "capacitor://localhost";
const ANDROID = "https://localhost";

const preflight = (t: ReturnType<typeof createTestApp>, origin: string) =>
  t.app.request("/v1/me", {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization,content-type",
    },
  });

describe("앱 화면 출처", () => {
  it("두 출처 모두 CORS 허용, credentials 는 주지 않음(웹은 그대로)", async () => {
    expect(APP_ORIGINS).toEqual([IOS, ANDROID]);
    const t = createTestApp();
    for (const o of [IOS, ANDROID]) {
      const r = await preflight(t, o);
      expect(r.headers.get("access-control-allow-origin")).toBe(o);
      expect(r.headers.get("access-control-allow-credentials")).toBeNull();
      expect(r.headers.get("access-control-allow-headers")).toContain("authorization");
    }
    const web = await preflight(t, WEB);
    expect(web.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(web.headers.get("access-control-allow-credentials")).toBe("true");
    for (const o of ["capacitor://evil", "http://localhost", "https://localhost.evil.example"]) {
      expect((await preflight(t, o)).headers.get("access-control-allow-origin")).not.toBe(o);
    }
  });

  it("Bearer 로 모든 API 사용, 응답에도 출처 허용 헤더", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", "bearer");
    for (const origin of [IOS, ANDROID]) {
      const r = await call(t, me, "GET", "/v1/me", undefined, { origin });
      expect(r.status).toBe(200);
      expect(r.res.headers.get("access-control-allow-origin")).toBe(origin);
      const created = await call(t, me, "POST", "/v1/spaces", { name: "앱에서" }, { origin });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
    }
  });

  it("앱 출처에서 온 세션 쿠키는 보지 않음(쿠키는 웹 전용)", async () => {
    const t = createTestApp();
    const me = await login(t, "민지", "cookie");
    const cookie = me.headers.cookie as string;
    expect((await call(t, null, "GET", "/v1/me", undefined, { cookie, origin: WEB })).status).toBe(
      200,
    );
    for (const origin of [IOS, ANDROID]) {
      expect((await call(t, null, "GET", "/v1/me", undefined, { cookie, origin })).status).toBe(
        401,
      );
      const post = await call(t, null, "POST", "/v1/spaces", { name: "몰래" }, { cookie, origin });
      expect(post.status).toBe(401);
    }
  });

  it("로그인 전 변경 요청은 앱 출처면 통과(Origin 검사), 모르는 출처는 403", async () => {
    const t = createTestApp();
    const login = (origin: string) =>
      call(t, null, "POST", "/v1/auth/dev-login", { name: "하니", mode: "token" }, { origin });
    expect((await login(IOS)).status).toBe(200);
    expect((await login(ANDROID)).status).toBe(200);
    expect((await login("capacitor://evil")).status).toBe(403);
  });

  it("링크 참여자: 앱은 참여자 헤더로 참여·쓰기, 앱 출처의 참여자 쿠키는 보지 않음", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", "bearer");
    const spaceId = await newSpace(t, owner);
    const appId = await newApp(t, owner, spaceId, "message");
    const token = await openLink(t, owner, appId);

    const g = await joinLink(t, "bearer", token, "하니", { origin: IOS });
    const write = await call(
      t,
      null,
      "POST",
      `/v1/l/${token}/data/collections/messages`,
      {
        text: "앱에서 남김",
      },
      { ...g.headers, origin: IOS },
    );
    expect(write.status, JSON.stringify(write.body)).toBe(201);
    expect(
      (await call(t, null, "GET", `/v1/l/${token}`, undefined, { ...g.headers, origin: IOS })).body
        .me,
    ).toMatchObject({ name: "하니" });

    const web = await joinLink(t, "cookie", token, "준호");
    const viaCookie = await call(t, null, "GET", `/v1/l/${token}`, undefined, {
      cookie: web.headers.cookie as string,
      origin: ANDROID,
    });
    expect(viaCookie.body.me).toBeNull();
  });

  it("웹·API 주소가 앱 출처와 같으면(로컬 실험) 앱 출처 목록에서 뺌", () => {
    const c = loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgres://x",
      API_ORIGIN: API,
      WEB_ORIGIN: ANDROID,
    });
    expect(c.appOrigins).toEqual([IOS]);
  });
});
