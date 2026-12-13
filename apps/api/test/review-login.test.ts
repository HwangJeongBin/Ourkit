import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config";
import { WEB, call, createTestApp } from "./helpers";

const CODE = "test-review-code-0123456789abcdef";
const PATH = "/v1/auth/review-login";

describe("스토어 심사용 로그인", () => {
  it("코드가 설정돼 있지 않으면 라우트가 없음(404)", async () => {
    const t = createTestApp();
    const r = await call(t, null, "POST", PATH, { code: CODE }, { origin: WEB });
    expect(r.status).toBe(404);
  });

  it("코드가 틀리면 401, 맞으면 늘 같은 심사 계정으로 들어감", async () => {
    const t = createTestApp({ env: { REVIEW_LOGIN_CODE: CODE } });
    const bad = await call(t, null, "POST", PATH, { code: `${CODE}x` }, { origin: WEB });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe("review_code_invalid");

    const a = await call(t, null, "POST", PATH, { code: CODE, mode: "token" }, { origin: WEB });
    expect(a.status).toBe(200);
    expect(a.body.user.displayName).toBe("스토어 심사");
    expect(a.body.user.ageGroup).toBe("adult");
    expect(typeof a.body.sessionToken).toBe("string");

    const b = await call(t, null, "POST", PATH, { code: CODE }, { origin: WEB });
    expect(b.status).toBe(200);
    expect(b.body.user.id).toBe(a.body.user.id);
    expect(b.res.headers.get("set-cookie")).toContain("HttpOnly");

    // 받은 토큰으로 내 정보와 공간을 봄
    const me = await call(t, null, "GET", "/v1/me", undefined, {
      authorization: `Bearer ${a.body.sessionToken}`,
    });
    expect(me.body.id).toBe(a.body.user.id);
  });

  it("같은 IP 에서 1분에 10번 넘게 시도하면 429", async () => {
    const t = createTestApp({ env: { REVIEW_LOGIN_CODE: CODE } });
    for (let i = 0; i < 10; i++) {
      const r = await call(t, null, "POST", PATH, { code: "wrong" }, { origin: WEB });
      expect(r.status).toBe(401);
    }
    const r = await call(t, null, "POST", PATH, { code: CODE }, { origin: WEB });
    expect(r.status).toBe(429);
  });

  it("코드가 24자보다 짧으면 서버가 시작을 거부", () => {
    expect(() =>
      loadConfig({
        NODE_ENV: "test",
        DATABASE_URL: "postgres://x",
        API_ORIGIN: "https://api.example.com",
        WEB_ORIGIN: "https://example.com",
        REVIEW_LOGIN_CODE: "short",
      }),
    ).toThrow(/REVIEW_LOGIN_CODE/);
  });
});
