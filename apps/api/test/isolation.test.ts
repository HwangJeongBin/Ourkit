import { describe, expect, it } from "vitest";
import { appRecords } from "../src/db/schema";
import { gcall, guestHeaders, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, call, createTestApp, db, login } from "./helpers";

/**
 * 격리 매트릭스. 공간 S1(앱 X), S2(앱 Y).
 * S1 멤버·X 링크 참여자가 어떤 경로로도 Y 의 데이터에 닿지 못해야 합니다.
 */
describe.each(["cookie", "bearer"] as AuthMode[])("공간 간 격리 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const a = await login(t, "S1주인", mode);
    const b = await login(t, "S2주인", mode);
    const s1 = await newSpace(t, a, "S1");
    const s2 = await newSpace(t, b, "S2");
    const x = await newApp(t, a, s1, "checklist");
    const y = await newApp(t, b, s2, "checklist");
    const yRec = await call(t, b, "POST", `/v1/apps/${y}/data/collections/items`, {
      text: "Y 비밀",
    });
    expect(yRec.status).toBe(201);
    await call(t, b, "PUT", `/v1/apps/${y}/data/kv/shared/note`, { value: "Y 공용" });
    const xRec = await call(t, a, "POST", `/v1/apps/${x}/data/collections/items`, {
      text: "X 항목",
    });
    const xToken = await openLink(t, a, x, { visibility: "public", level: "check_add" });
    const yToken = await openLink(t, b, y, { visibility: "public", level: "check_add" });
    return {
      t,
      a,
      b,
      s1,
      s2,
      x,
      y,
      yRecId: yRec.body.id as string,
      xRecId: xRec.body.id as string,
      xToken,
      yToken,
    };
  }

  it("멤버 경로: S1 멤버는 Y 의 모든 동사에서 404", async () => {
    const { t, a, s2, y, yRecId } = await setup();
    const tries = [
      call(t, a, "GET", `/v1/spaces/${s2}/apps`),
      call(t, a, "POST", `/v1/spaces/${s2}/apps`, { engine: "qna", title: "침입" }),
      call(t, a, "GET", `/v1/apps/${y}`),
      call(t, a, "PATCH", `/v1/apps/${y}`, { version: 1, title: "x" }),
      call(t, a, "DELETE", `/v1/apps/${y}`),
      call(t, a, "GET", `/v1/apps/${y}/editors`),
      call(t, a, "PUT", `/v1/apps/${y}/editors/${a.userId}`),
      call(t, a, "GET", `/v1/apps/${y}/link`),
      call(t, a, "PUT", `/v1/apps/${y}/link`, { enabled: false }),
      call(t, a, "POST", `/v1/apps/${y}/link/rotate`),
      call(t, a, "GET", `/v1/apps/${y}/data/collections/items`),
      call(t, a, "POST", `/v1/apps/${y}/data/collections/items`, { text: "침입" }),
      call(t, a, "PATCH", `/v1/apps/${y}/data/collections/items/${yRecId}`, { done: true }),
      call(t, a, "DELETE", `/v1/apps/${y}/data/collections/items/${yRecId}`),
      call(t, a, "GET", `/v1/apps/${y}/data/kv/shared/note`),
      call(t, a, "PUT", `/v1/apps/${y}/data/kv/me/note`, { value: 1 }),
    ];
    for (const r of await Promise.all(tries)) expect(r.status).toBe(404);
  });

  it("X 경로에 Y 의 recordId 를 넣어도 찾을 수 없음", async () => {
    const { t, a, x, yRecId, b, y } = await setup();
    expect(
      (await call(t, a, "PATCH", `/v1/apps/${x}/data/collections/items/${yRecId}`, { done: true }))
        .status,
    ).toBe(404);
    expect(
      (await call(t, a, "DELETE", `/v1/apps/${x}/data/collections/items/${yRecId}`)).status,
    ).toBe(404);
    const still = await call(t, b, "GET", `/v1/apps/${y}/data/collections/items`);
    expect(still.body.records[0].data).toMatchObject({ text: "Y 비밀", done: false });
  });

  it("다른 컬렉션 이름이나 잘못된 id 는 404", async () => {
    const { t, a, x, xRecId } = await setup();
    expect((await call(t, a, "GET", `/v1/apps/${x}/data/collections/answers`)).status).toBe(404);
    expect(
      (await call(t, a, "PATCH", `/v1/apps/${x}/data/collections/answers/${xRecId}`, { text: "a" }))
        .status,
    ).toBe(404);
    expect((await call(t, a, "DELETE", `/v1/apps/${x}/data/collections/items/nope`)).status).toBe(
      404,
    );
    expect((await call(t, a, "GET", `/v1/apps/${x}/data/kv/other/k`)).status).toBe(404);
  });

  it("X 링크 참여자: X 토큰으로 Y 기록을 건드리거나, X 참여자 토큰을 Y 링크에 쓸 수 없음", async () => {
    const { t, xToken, yToken, yRecId, b, y } = await setup();
    const gx = await joinLink(t, mode, xToken, "손님");
    expect(
      (
        await gcall(t, gx, "PATCH", `/v1/l/${xToken}/data/collections/items/${yRecId}`, {
          done: true,
        })
      ).status,
    ).toBe(404);
    expect(
      (await gcall(t, gx, "DELETE", `/v1/l/${xToken}/data/collections/items/${yRecId}`)).status,
    ).toBe(404);
    // X 참여자 토큰을 Y 링크에 → 참여자 아님
    const cross = await gcall(
      t,
      guestHeaders(mode, gx.secret),
      "GET",
      `/v1/l/${yToken}/data/collections/items`,
    );
    expect(cross.status).toBe(401);
    const crossWrite = await gcall(t, gx, "POST", `/v1/l/${yToken}/data/collections/items`, {
      text: "침입",
    });
    expect(crossWrite.status).toBe(401);
    expect(
      (await call(t, b, "GET", `/v1/apps/${y}/data/collections/items`)).body.records,
    ).toHaveLength(1);
  });

  it("멤버 세션은 링크 경로에서 참여자로 인정되지 않고, 참여자 토큰은 멤버 경로에서 쓸 수 없음", async () => {
    const { t, a, x, xToken } = await setup();
    expect((await call(t, a, "GET", `/v1/l/${xToken}/data/collections/items`)).status).toBe(401);
    const g = await joinLink(t, mode, xToken, "손님");
    expect((await gcall(t, g, "GET", `/v1/apps/${x}/data/collections/items`)).status).toBe(401);
  });

  it("꺼진 링크, 재발급 전 토큰, 삭제된 앱의 링크는 404", async () => {
    const { t, a, x, xToken } = await setup();
    const g = await joinLink(t, mode, xToken, "손님");
    await call(t, a, "PUT", `/v1/apps/${x}/link`, { enabled: false });
    expect((await call(t, null, "GET", `/v1/l/${xToken}`)).status).toBe(404);
    expect((await gcall(t, g, "GET", `/v1/l/${xToken}/data/collections/items`)).status).toBe(404);

    await call(t, a, "PUT", `/v1/apps/${x}/link`, { enabled: true });
    expect((await gcall(t, g, "GET", `/v1/l/${xToken}/data/collections/items`)).status).toBe(200);
    const rotated = (await call(t, a, "POST", `/v1/apps/${x}/link/rotate`)).body.token as string;
    expect((await gcall(t, g, "GET", `/v1/l/${xToken}/data/collections/items`)).status).toBe(404);
    // 재발급 전 참여자 토큰은 새 링크에서도 무효
    expect(
      (
        await gcall(
          t,
          guestHeaders(mode, g.secret),
          "GET",
          `/v1/l/${rotated}/data/collections/items`,
        )
      ).status,
    ).toBe(401);

    await call(t, a, "DELETE", `/v1/apps/${x}`);
    expect((await call(t, null, "GET", `/v1/l/${rotated}`)).status).toBe(404);
    expect((await call(t, null, "GET", "/v1/l/not-a-token")).status).toBe(404);
  });

  it("DB 수준: 다른 공간의 space_id 로 기록을 넣으면 복합 FK 가 거부", async () => {
    const { a, x, s2 } = await setup();
    await expect(
      db
        .insert(appRecords)
        .values({ appId: x, spaceId: s2, collection: "items", authorUserId: a.userId, data: {} }),
    ).rejects.toThrow();
  });
});
