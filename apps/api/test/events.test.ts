import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { apps } from "../src/db/schema";
import { manittoPairs } from "../src/services/draws";
import { addMember, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type Agent, type AuthMode, type TestApp, call, createTestApp, db, login } from "./helpers";

/**
 * 이벤트(2-5): 깜짝 숨김(⑨)·뽑기와 마니또(⑩).
 * - 주인공은 공개 시각 전까지 모든 경로(앱 정보·실행·데이터·HTML·링크)에서 404, 목록에는 가린 제목으로만
 * - 마니또는 내 결과만, 자기 자신은 나오지 않고, 한 번 뽑으면 고정(다시 뽑기는 만든 사람만)
 * 테스트 시계는 2026-12-03T00:00Z 에서 시작합니다.
 */

async function newHtmlApp(t: TestApp, who: Agent, spaceId: string, title = "하니 생일 롤링페이퍼") {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title,
    html: "<!doctype html><html><head></head><body>몰래 준비</body></html>",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

const d = (appId: string) => `/v1/apps/${appId}/data`;
const REVEAL = "2026-12-10T09:00:00+09:00";

describe.each(["cookie", "bearer"] as AuthMode[])("깜짝 숨김 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const hero = await login(t, "하니", mode);
    const friend = await login(t, "다니엘", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, hero);
    await addMember(t, owner, spaceId, friend);
    const app = await newHtmlApp(t, owner, spaceId);
    const set = (who: Agent, body: unknown) =>
      call(t, who, "PUT", `/v1/apps/${app}/surprise`, body);
    return { t, owner, hero, friend, outsider, spaceId, app, set };
  }

  it("주인공은 공개 전까지 모든 경로에서 404, 다른 멤버는 평소처럼", async () => {
    const { t, owner, hero, friend, app, set } = await setup();
    // 주인공이 숨김 전에 받아 둔 실행 표도 숨김 뒤에는 열리지 않아야 함
    const early = await call(t, hero, "POST", `/v1/apps/${app}/run`, {});
    expect(early.status).toBe(200);

    const r = await set(owner, { userId: hero.userId, revealAt: REVEAL });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.surprise).toEqual({
      userId: hero.userId,
      revealAt: "2026-12-10T00:00:00.000Z",
      forMe: false,
    });

    const blocked: [string, string, unknown?][] = [
      ["GET", `/v1/apps/${app}`],
      ["PATCH", `/v1/apps/${app}`, { title: "x", version: 2 }],
      ["DELETE", `/v1/apps/${app}`],
      ["POST", `/v1/apps/${app}/run`, {}],
      ["GET", `/v1/apps/${app}/html`],
      ["GET", `/v1/apps/${app}/html/versions`],
      ["GET", `/v1/apps/${app}/editors`],
      ["GET", `/v1/apps/${app}/link`],
      ["DELETE", `/v1/apps/${app}/surprise`],
      ["GET", `${d(app)}/collections/papers`],
      ["POST", `${d(app)}/collections/papers`, { msg: "몰래" }],
      ["GET", `${d(app)}/members`],
      ["GET", `${d(app)}/local`],
      ["GET", `${d(app)}/kv/me/k`],
      ["POST", `${d(app)}/draws/r1/pick`, { candidates: ["a"], count: 1 }],
    ];
    for (const [m, p, body] of blocked) {
      expect((await call(t, hero, m, p, body)).status, `${m} ${p}`).toBe(404);
    }
    expect((await call(t, null, "GET", `/v1/run/${early.body.ticket}`)).status).toBe(404);

    // 다른 멤버는 그대로
    expect(
      (await call(t, friend, "POST", `${d(app)}/collections/papers`, { msg: "축하해" })).status,
    ).toBe(201);
    expect((await call(t, friend, "POST", `/v1/apps/${app}/run`, {})).status).toBe(200);
    expect((await call(t, friend, "GET", `/v1/apps/${app}`)).body.surprise.forMe).toBe(false);
  });

  it("목록에서 주인공에게는 제목·템플릿을 가리고 공개 시각만, 시각이 지나면 모두 열림", async () => {
    const { t, owner, hero, friend, spaceId, app, set } = await setup();
    await set(owner, { userId: hero.userId, revealAt: REVEAL });
    const mine = (await call(t, hero, "GET", `/v1/spaces/${spaceId}/apps`)).body.apps;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      id: app,
      title: "깜짝 선물",
      templateId: null,
      surprise: { forMe: true, revealAt: "2026-12-10T00:00:00.000Z" },
    });
    expect(JSON.stringify(mine)).not.toContain("롤링페이퍼");
    const theirs = (await call(t, friend, "GET", `/v1/spaces/${spaceId}/apps`)).body.apps;
    expect(theirs[0]).toMatchObject({ title: "하니 생일 롤링페이퍼", surprise: { forMe: false } });

    t.clock.advanceDays(7); // 12-10 00:00Z
    expect((await call(t, hero, "GET", `/v1/apps/${app}`)).status).toBe(200);
    const after = (await call(t, hero, "GET", `/v1/spaces/${spaceId}/apps`)).body.apps;
    expect(after[0]).toMatchObject({ title: "하니 생일 롤링페이퍼", surprise: null });
    expect((await call(t, hero, "GET", `${d(app)}/collections/papers`)).status).toBe(200);
  });

  it("정하기·풀기는 만든 사람·편집자만, 주인공은 지금 멤버이고 나·만든 사람은 안 됨, 1년 안", async () => {
    const { t, owner, hero, friend, outsider, app, set } = await setup();
    const ok = { userId: hero.userId, revealAt: REVEAL };
    expect((await set(friend, ok)).status).toBe(403);
    expect((await set(outsider, ok)).status).toBe(404);
    expect((await set(owner, { userId: owner.userId, revealAt: REVEAL })).status).toBe(400);
    expect((await set(owner, { userId: outsider.userId, revealAt: REVEAL })).status).toBe(400);
    expect(
      (await set(owner, { userId: hero.userId, revealAt: "2026-12-01T00:00:00Z" })).status,
    ).toBe(400);
    expect(
      (await set(owner, { userId: hero.userId, revealAt: "2028-01-01T00:00:00Z" })).status,
    ).toBe(400);
    expect((await set(owner, { userId: hero.userId, revealAt: "내일" })).status).toBe(400);

    // 편집자는 정할 수 있지만 만든 사람을 주인공으로는 못 함
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${app}/editors/${friend.userId}`, {})).status,
    ).toBe(200);
    expect((await set(friend, { userId: owner.userId, revealAt: REVEAL })).status).toBe(400);
    expect((await set(friend, ok)).status).toBe(200);
    expect((await call(t, hero, "GET", `/v1/apps/${app}`)).status).toBe(404);
    // 풀면 바로 열림
    const off = await call(t, friend, "DELETE", `/v1/apps/${app}/surprise`);
    expect(off.status).toBe(200);
    expect(off.body.surprise).toBeNull();
    expect((await call(t, hero, "GET", `/v1/apps/${app}`)).status).toBe(200);
    // HTML 앱이 아니면 쓸 수 없음
    const qna = await newApp(
      t,
      owner,
      (await call(t, owner, "GET", `/v1/apps/${app}`)).body.spaceId,
    );
    expect((await call(t, owner, "PUT", `/v1/apps/${qna}/surprise`, ok)).status).toBe(400);
  });

  it("테마를 고치거나 HTML 을 다시 올려도 깜짝 숨김은 그대로", async () => {
    const { t, owner, hero, app, set } = await setup();
    const s = await set(owner, { userId: hero.userId, revealAt: REVEAL });
    const patched = await call(t, owner, "PATCH", `/v1/apps/${app}`, {
      version: s.body.version,
      config: { theme: s.body.config.theme },
      title: "새 제목",
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    const up = await call(t, owner, "PUT", `/v1/apps/${app}/html`, {
      html: "<!doctype html><html><head></head><body>v2</body></html>",
      version: patched.body.version,
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect((await call(t, hero, "GET", `/v1/apps/${app}`)).status).toBe(404);
    expect(up.body.app.surprise.userId).toBe(hero.userId);
  });

  it("주인공이 로그인한 채로 공유 링크를 열어도 404", async () => {
    const { t, owner, hero, app, set } = await setup();
    await db
      .update(apps)
      .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
      .where(eq(apps.id, app));
    const token = await openLink(t, owner, app, { visibility: "public", nicknameMode: "required" });
    const guest = await joinLink(t, mode, token, "손님");
    await set(owner, { userId: hero.userId, revealAt: REVEAL });
    expect((await call(t, hero, "GET", `/v1/l/${token}`)).status).toBe(404);
    expect((await call(t, hero, "POST", `/v1/l/${token}/join`, { nickname: "하니" })).status).toBe(
      404,
    );
    // 로그인하지 않은 참여자는 평소처럼
    expect(
      (
        await call(
          t,
          null,
          "GET",
          `/v1/l/${token}/data/collections/papers`,
          undefined,
          guest.headers,
        )
      ).status,
    ).toBe(200);
  });
});

describe("마니또 짝 만들기", () => {
  it("자기 자신이 나오지 않고 모두 한 번씩 받으며, 3명 이상이면 서로 짝이 없음", () => {
    for (let n = 2; n <= 10; n++) {
      const ids = Array.from({ length: n }, (_, i) => `u${i}`);
      for (let k = 0; k < 50; k++) {
        const p = manittoPairs(ids);
        expect(Object.keys(p).sort()).toEqual([...ids].sort());
        expect(new Set(Object.values(p)).size).toBe(n);
        for (const [a, b] of Object.entries(p)) {
          expect(a).not.toBe(b);
          if (n >= 3) expect(p[b]).not.toBe(a);
        }
      }
    }
  });
});

describe.each(["cookie", "bearer"] as AuthMode[])("뽑기·마니또 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const a = await login(t, "하니", mode);
    const b = await login(t, "다니엘", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, a);
    await addMember(t, owner, spaceId, b);
    const app = await newHtmlApp(t, owner, spaceId, "연말 마니또");
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const otherApp = await newHtmlApp(t, outsider, otherSpace, "남의 앱");
    const manitto = (who: Agent, key = "round1", appId = app) =>
      call(t, who, "POST", `${d(appId)}/draws/${key}/manitto`, {});
    return { t, owner, a, b, outsider, spaceId, app, otherApp, manitto };
  }

  it("마니또: 내 결과만, 자기 자신은 안 나오고, 다시 불러도 같음", async () => {
    const { t, owner, a, b, app, manitto } = await setup();
    const people = [owner, a, b];
    const first = new Map<string, string>();
    for (const p of people) {
      const r = await manitto(p);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(Object.keys(r.body)).toEqual(["giveTo"]);
      expect(r.body.giveTo).not.toBe(p.name);
      first.set(p.name, r.body.giveTo);
    }
    // 모두 서로 다른 사람을 받음
    expect(new Set(first.values()).size).toBe(3);
    for (const p of people) expect((await manitto(p)).body.giveTo).toBe(first.get(p.name));
    // 응답 어디에도 남의 짝·내부 id 가 없음
    const raw = JSON.stringify((await manitto(a)).body);
    for (const p of people) expect(raw).not.toContain(p.userId);
    // shared 범위 kv 로도 결과를 읽을 수 없음(뽑기는 별도 owner_kind)
    const kv = await call(t, a, "GET", `${d(app)}/kv/shared/round1`);
    expect(JSON.stringify(kv.body)).not.toContain("pairs");
  });

  it("다시 뽑기는 만든 사람만, 뽑은 뒤 들어온 사람은 결과 없음(다시 뽑으면 포함)", async () => {
    const { t, owner, a, spaceId, app, manitto } = await setup();
    await manitto(a);
    const late = await login(t, "혜인", mode);
    await addMember(t, owner, spaceId, late);
    expect((await manitto(late)).body).toEqual({ giveTo: null });
    expect((await call(t, a, "DELETE", `${d(app)}/draws/round1`)).status).toBe(403);
    expect((await call(t, owner, "DELETE", `${d(app)}/draws/round1`)).status).toBe(200);
    const again = await manitto(late);
    expect(again.body.giveTo).toEqual(expect.any(String));
    expect(again.body.giveTo).not.toBe("혜인");
  });

  it("혼자면 마니또를 못 하고, 공간 밖·HTML 이 아닌 앱은 404, 이름 모양이 틀리면 404", async () => {
    const { t, outsider, owner, a, app, otherApp, spaceId, manitto } = await setup();
    expect((await manitto(outsider, "round1", otherApp)).status).toBe(400);
    expect((await manitto(outsider)).status).toBe(404);
    expect((await manitto(a, "a b")).status).toBe(404);
    const qna = await newApp(t, owner, spaceId);
    expect((await manitto(owner, "round1", qna)).status).toBe(404);
    expect(app).toBeTruthy();
  });

  it("뽑기: 처음 결과로 고정되어 모두 같은 결과, 개수·후보 검사, 같은 이름으로 다른 종류는 409", async () => {
    const { t, owner, a, b, app } = await setup();
    const pick = (who: Agent, body: unknown, key = "lunch") =>
      call(t, who, "POST", `${d(app)}/draws/${key}/pick`, body);
    expect((await pick(a, { candidates: ["짜장"], count: 2 })).status).toBe(400);
    expect((await pick(a, { candidates: [], count: 1 })).status).toBe(400);
    const first = await pick(a, { candidates: ["짜장", "짬뽕", "볶음밥"], count: 2 });
    expect(first.status).toBe(200);
    expect(first.body.result).toHaveLength(2);
    expect(new Set(first.body.result).size).toBe(2);
    for (const x of first.body.result) expect(["짜장", "짬뽕", "볶음밥"]).toContain(x);
    // 다른 사람이 다른 후보로 불러도 처음 결과
    expect((await pick(b, { candidates: ["피자"], count: 1 })).body).toEqual(first.body);
    expect((await pick(owner, { candidates: ["짜장"], count: 1 })).body).toEqual(first.body);
    expect((await call(t, owner, "POST", `${d(app)}/draws/lunch/manitto`, {})).status).toBe(409);
    // 다시 뽑기 후에는 새 후보로
    await call(t, owner, "DELETE", `${d(app)}/draws/lunch`);
    expect((await pick(b, { candidates: ["피자"], count: 1 })).body).toEqual({ result: ["피자"] });
  });

  it("역할 나눠 주기: 내 카드만, 카드 수만큼 나가고 나머지는 rest, 다시 불러도 같음", async () => {
    const { t, owner, a, b, app } = await setup();
    const deal = (who: Agent, body: unknown, key = "game1") =>
      call(t, who, "POST", `${d(app)}/draws/${key}/deal`, body);
    expect((await deal(a, { cards: ["마피아", "의사", "경찰", "x"], rest: "시민" })).status).toBe(
      400,
    );
    const body = { cards: ["마피아"], rest: "시민" };
    const got = new Map<string, string>();
    for (const p of [owner, a, b]) {
      const r = await deal(p, body);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      expect(Object.keys(r.body).sort()).toEqual(["card", "total"]);
      expect(r.body.total).toBe(3);
      got.set(p.name, r.body.card);
    }
    expect([...got.values()].sort()).toEqual(["마피아", "시민", "시민"]);
    // 다른 카드로 불러도 처음 결과, 응답에 남의 카드·id 없음
    const again = await deal(a, { cards: ["다른"], rest: "다른" });
    expect(again.body.card).toBe(got.get("하니"));
    for (const p of [owner, a, b]) expect(JSON.stringify(again.body)).not.toContain(p.userId);
    expect(
      JSON.stringify((await call(t, a, "GET", `${d(app)}/kv/shared/game1`)).body),
    ).not.toContain("cards");
  });

  it("라이어 게임: 단어 하나를 몰래 골라 {단어} 자리에, 라이어만 다른 카드", async () => {
    const { t, owner, a, b, app } = await setup();
    const words = ["사과", "바나나", "포도", "딸기"];
    const cards = await Promise.all(
      [owner, a, b].map(
        async (p) =>
          (
            await call(t, p, "POST", `${d(app)}/draws/liar1/deal`, {
              cards: ["라이어"],
              rest: "제시어: {단어}",
              words,
            })
          ).body.card as string,
      ),
    );
    const liar = cards.filter((c) => c === "라이어");
    const others = cards.filter((c) => c !== "라이어");
    expect(liar).toHaveLength(1);
    expect(new Set(others).size).toBe(1);
    expect(words.map((w) => `제시어: ${w}`)).toContain(others[0]);
  });

  it("역할 나눠 주기는 멤버만, 나눈 뒤 들어온 사람은 카드 없음", async () => {
    const { t, owner, spaceId, app } = await setup();
    const body = { cards: ["마피아"], rest: "시민" };
    await call(t, owner, "POST", `${d(app)}/draws/g/deal`, body);
    const late = await login(t, "혜인", mode);
    await addMember(t, owner, spaceId, late);
    expect((await call(t, late, "POST", `${d(app)}/draws/g/deal`, body)).body).toEqual({
      card: null,
      total: 3,
    });
    await db
      .update(apps)
      .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
      .where(eq(apps.id, app));
    const token = await openLink(t, owner, app, { visibility: "public", nicknameMode: "required" });
    const guest = await joinLink(t, mode, token, "손님");
    const r = await call(t, null, "POST", `/v1/l/${token}/data/draws/g/deal`, body, guest.headers);
    expect(r.status).toBe(403);
  });

  it("링크 참여자: 뽑기 결과는 같이 보고, 마니또·다시 뽑기는 못 함", async () => {
    const { t, owner, a, app } = await setup();
    await db
      .update(apps)
      .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
      .where(eq(apps.id, app));
    const token = await openLink(t, owner, app, { visibility: "public", nicknameMode: "required" });
    const guest = await joinLink(t, mode, token, "손님");
    const g = (method: string, path: string, body?: unknown) =>
      call(t, null, method, `/v1/l/${token}/data${path}`, body, guest.headers);
    const mine = await call(t, a, "POST", `${d(app)}/draws/lunch/pick`, {
      candidates: ["a", "b", "c"],
      count: 1,
    });
    expect((await g("POST", "/draws/lunch/pick", { candidates: ["z"], count: 1 })).body).toEqual(
      mine.body,
    );
    expect((await g("POST", "/draws/round1/manitto", {})).status).toBe(403);
    expect((await g("DELETE", "/draws/lunch")).status).toBe(403);
  });
});
