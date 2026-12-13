import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { authIdentities, users } from "../src/db/schema";
import { call, createTestApp, db, login } from "./helpers";

// 테스트 시계는 2026-12-03 09:00 KST 에서 시작합니다.

describe("생년월일 (결정 2026-12-14)", () => {
  it("넣기 전에는 unknown, 넣으면 나이 구간이 나옴", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie", null);
    expect((await call(t, a, "GET", "/v1/me")).body.ageGroup).toBe("unknown");

    const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "2010-12-03" });
    expect(r.status).toBe(200);
    expect(r.body.ageGroup).toBe("teen"); // 오늘 만 16세
    expect((await call(t, a, "GET", "/v1/me")).body.ageGroup).toBe("teen");
  });

  it("만 18세 생일 당일부터 adult", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "bearer", null);
    const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "2008-12-03" });
    expect(r.body.ageGroup).toBe("adult");
    const b = await login(t, "지수", "bearer", null);
    const r2 = await call(t, b, "POST", "/v1/me/birth-date", { birthDate: "2008-12-04" });
    expect(r2.body.ageGroup).toBe("teen");
  });

  it("한 번 넣으면 다시 못 바꿈", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie", null);
    await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "2010-01-01" });
    const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "1990-01-01" });
    expect(r.status).toBe(409);
    expect((await call(t, a, "GET", "/v1/me")).body.ageGroup).toBe("teen");
  });

  it("없는 날짜·미래·너무 옛날은 거름", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie", null);
    for (const birthDate of ["2010-02-30", "2027-01-01", "1800-01-01", "2010/01/01"]) {
      const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate });
      expect(r.status, birthDate).toBe(400);
    }
    expect((await call(t, a, "GET", "/v1/me")).body.ageGroup).toBe("unknown");
  });

  it.each(["cookie", "bearer"] as const)(
    "만 14세 미만이면 저장하지 않고 계정을 지움 (%s)",
    async (mode) => {
      const t = createTestApp();
      const a = await login(t, "어린이", mode, null);
      const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "2012-12-04" });
      expect(r.status).toBe(403);
      expect(r.body.error.code).toBe("under_14");
      if (mode === "cookie") expect(r.res.headers.get("set-cookie") ?? "").toMatch(/ok_session=;/);
      // 세션·로그인 수단이 없어지고, 이름·생년월일도 남지 않음
      expect((await call(t, a, "GET", "/v1/me")).status).toBe(401);
      const ids = await db.select().from(authIdentities).where(eq(authIdentities.userId, a.userId));
      expect(ids).toHaveLength(0);
      const [u] = await db.select().from(users).where(eq(users.id, a.userId));
      expect(u?.birthDate).toBeNull();
      expect(u?.displayName).not.toBe("어린이");
    },
  );

  it("만 14세 생일 당일은 가입됨", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie", null);
    const r = await call(t, a, "POST", "/v1/me/birth-date", { birthDate: "2012-12-03" });
    expect(r.status).toBe(200);
    expect(r.body.ageGroup).toBe("teen");
  });

  it("탈퇴하면 생년월일도 지움", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", "cookie");
    expect((await call(t, a, "DELETE", "/v1/me", { confirm: true })).status).toBe(200);
    const [u] = await db.select().from(users).where(eq(users.id, a.userId));
    expect(u?.birthDate).toBeNull();
  });
});
