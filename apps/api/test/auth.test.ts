import { count, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { authIdentities, spaceMembers, spaces } from "../src/db/schema";
import { WEB, call, createTestApp, db, login } from "./helpers";

describe("인증: 세션 없음 → 401", () => {
  it("아무 인증 없이 /me", async () => {
    const t = createTestApp();
    expect((await call(t, null, "GET", "/v1/me")).status).toBe(401);
  });

  it("잘못된 쿠키", async () => {
    const t = createTestApp();
    const r = await call(t, null, "GET", "/v1/me", undefined, { cookie: "ok_session=nope" });
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthorized");
  });

  it("잘못된 Bearer", async () => {
    const t = createTestApp();
    const r = await call(t, null, "GET", "/v1/me", undefined, { authorization: "Bearer nope" });
    expect(r.status).toBe(401);
  });

  it("Bearer 가 틀리면 쿠키가 맞아도 쿠키로 넘어가지 않음", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    const r = await call(t, a, "GET", "/v1/me", undefined, { authorization: "Bearer wrong" });
    expect(r.status).toBe(401);
  });

  it("보호된 공간 API 도 401", async () => {
    const t = createTestApp();
    expect((await call(t, null, "GET", "/v1/spaces")).status).toBe(401);
    const r = await call(t, null, "POST", "/v1/spaces", { name: "x" }, { origin: WEB });
    expect(r.status).toBe(401);
  });
});

describe.each(["cookie", "bearer"] as const)("인증 (%s)", (mode) => {
  it("로그인하면 /me 가 내 정보를 돌려줌", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    const r = await call(t, a, "GET", "/v1/me");
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ id: a.userId, displayName: "민지", avatarUrl: null });
  });

  it("로그아웃하면 세션이 폐기됨", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    expect((await call(t, a, "POST", "/v1/auth/logout", {})).status).toBe(200);
    expect((await call(t, a, "GET", "/v1/me")).status).toBe(401);
  });

  it("30일이 지나면 세션 만료", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    t.clock.advanceDays(29);
    expect((await call(t, a, "GET", "/v1/me")).status).toBe(200);
    t.clock.advanceDays(2);
    expect((await call(t, a, "GET", "/v1/me")).status).toBe(401);
  });

  it("이름 바꾸기와 검증", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    const ok = await call(t, a, "PATCH", "/v1/me", { displayName: "  민지짱 " });
    expect(ok.body.displayName).toBe("민지짱");
    expect((await call(t, a, "PATCH", "/v1/me", { displayName: "" })).status).toBe(400);
    expect((await call(t, a, "PATCH", "/v1/me", { displayName: "가".repeat(21) })).status).toBe(
      400,
    );
  });
});

describe("CSRF: 쿠키로 인증한 변경 요청은 Origin 을 확인", () => {
  it("Origin 없음 → 403", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    const r = await call(
      t,
      { ...a, headers: { cookie: a.headers.cookie ?? "" } },
      "POST",
      "/v1/spaces",
      {
        name: "우리",
      },
    );
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("invalid_origin");
  });

  it("위조된 Origin → 403", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    const r = await call(
      t,
      a,
      "POST",
      "/v1/spaces",
      { name: "우리" },
      { origin: "https://evil.example" },
    );
    expect(r.status).toBe(403);
  });

  it("허용된 Origin → 통과", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    expect((await call(t, a, "POST", "/v1/spaces", { name: "우리" })).status).toBe(201);
  });

  it("Bearer 요청은 Origin 이 없어도 통과 (네이티브 앱)", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "bearer");
    expect(a.headers.origin).toBeUndefined();
    expect((await call(t, a, "POST", "/v1/spaces", { name: "우리" })).status).toBe(201);
  });

  it("GET 은 Origin 검사 안 함", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    const r = await call(t, a, "GET", "/v1/me", undefined, { origin: "https://evil.example" });
    expect(r.status).toBe(200);
  });

  it("로그인 요청(dev-login)도 Origin 이 필요 (로그인 CSRF 방지)", async () => {
    const t = createTestApp();
    const r = await call(t, null, "POST", "/v1/auth/dev-login", { name: "민지" });
    expect(r.status).toBe(403);
  });
});

describe("CORS", () => {
  it("웹 출처만 credentials 와 함께 허용", async () => {
    const t = createTestApp();
    const ok = await t.app.request("/v1/me", {
      method: "OPTIONS",
      headers: { origin: WEB, "access-control-request-method": "POST" },
    });
    expect(ok.headers.get("access-control-allow-origin")).toBe(WEB);
    expect(ok.headers.get("access-control-allow-credentials")).toBe("true");

    const bad = await t.app.request("/v1/me", {
      method: "OPTIONS",
      headers: { origin: "https://evil.example", "access-control-request-method": "POST" },
    });
    expect(bad.headers.get("access-control-allow-origin")).not.toBe("https://evil.example");
  });
});

describe("개발용 로그인", () => {
  it("처음 로그인하면 1인 공간 '내 공간'이 생기고, 다시 로그인해도 중복 생성 안 함", async () => {
    const t = createTestApp();
    const a1 = await login(t, "민지", "cookie");
    const a2 = await login(t, "민지", "bearer");
    expect(a2.userId).toBe(a1.userId);

    const [ids] = await db
      .select({ n: count() })
      .from(authIdentities)
      .where(eq(authIdentities.userId, a1.userId));
    expect(ids?.n).toBe(1);

    const r = await call(t, a1, "GET", "/v1/spaces");
    expect(r.body.spaces).toHaveLength(1);
    expect(r.body.spaces[0]).toMatchObject({ name: "내 공간", myRole: "owner", memberCount: 1 });
  });

  it("DEV_LOGIN 이 꺼져 있으면 라우트가 없음", async () => {
    const t = createTestApp({ env: { DEV_LOGIN: "0" } });
    const r = await call(t, null, "POST", "/v1/auth/dev-login", { name: "민지" }, { origin: WEB });
    expect(r.status).toBe(404);
  });

  it("운영 환경에서 DEV_LOGIN=1 이면 서버가 시작을 거부", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "production",
        DATABASE_URL: "postgres://x",
        API_ORIGIN: "https://api.example.com",
        WEB_ORIGIN: "https://example.com",
        DEV_LOGIN: "1",
      }),
    ).toThrow(/DEV_LOGIN/);
  });

  it("동시에 처음 로그인해도 사용자·공간이 하나만 생김", async () => {
    const t = createTestApp();
    const agents = await Promise.all([1, 2, 3, 4].map(() => login(t, "동시", "bearer")));
    expect(new Set(agents.map((a) => a.userId)).size).toBe(1);
    const owned = await db
      .select({ id: spaces.id })
      .from(spaceMembers)
      .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
      .where(eq(spaceMembers.userId, agents[0]?.userId ?? ""));
    expect(owned).toHaveLength(1);
  });
});
