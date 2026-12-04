import { LOCAL_STORAGE_MAX_BYTES, RECORD_MAX_BYTES } from "@ourkit/schema";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { apps } from "../src/db/schema";
import { addMember, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type Agent, type AuthMode, type TestApp, call, createTestApp, db, login } from "./helpers";

/**
 * HTML 앱 연결 다리(2-3)가 쓰는 서버 기능: html 컬렉션 규칙, localStorage 대체품(local),
 * 멤버 이름, 점수판. 모두 앱·공간 격리와 "내 것만" 규칙을 확인합니다.
 */

async function newHtmlApp(t: TestApp, who: Agent, spaceId: string) {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "우리 게임",
    html: "<!doctype html><html><head></head><body>게임</body></html>",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

const d = (appId: string) => `/v1/apps/${appId}/data`;

describe.each(["cookie", "bearer"] as AuthMode[])("HTML 앱 연결 다리 서버 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const app = await newHtmlApp(t, owner, spaceId);
    const otherApp = await newHtmlApp(t, outsider, otherSpace);
    return { t, owner, friend, outsider, spaceId, otherSpace, app, otherApp };
  }

  describe("컬렉션", () => {
    it("HTML 이 정한 이름이면 모두 같은 규칙: 모두 읽고 추가, 고치고 지우기는 내 것만", async () => {
      const { t, owner, friend, app } = await setup();
      const a = await call(t, friend, "POST", `${d(app)}/collections/votes`, { choice: "A" });
      expect(a.status).toBe(201);
      expect(a.body.data).toEqual({ choice: "A" });
      // 한글 이름도 됨
      expect((await call(t, owner, "POST", `${d(app)}/collections/투표`, { n: 1 })).status).toBe(
        201,
      );

      const list = await call(t, owner, "GET", `${d(app)}/collections/votes`);
      expect(list.body.records).toHaveLength(1);
      expect(list.body.records[0].mine).toBe(false);

      const id = a.body.id as string;
      // 만든 사람(관리자)도 남의 기록은 고칠 수 없음
      expect(
        (await call(t, owner, "PATCH", `${d(app)}/collections/votes/${id}`, { choice: "B" }))
          .status,
      ).toBe(403);
      const up = await call(t, friend, "PATCH", `${d(app)}/collections/votes/${id}`, {
        note: "바꿈",
      });
      expect(up.status).toBe(200);
      // 받은 키만 덮어씀
      expect(up.body.data).toEqual({ choice: "A", note: "바꿈" });
      expect((await call(t, friend, "DELETE", `${d(app)}/collections/votes/${id}`)).status).toBe(
        200,
      );
    });

    it("멤버는 남의 기록을 지울 수 없음(만든 사람·편집자는 관리 목적으로 가능)", async () => {
      const { t, owner, friend, app } = await setup();
      const mine = await call(t, owner, "POST", `${d(app)}/collections/votes`, { v: 1 });
      expect(
        (await call(t, friend, "DELETE", `${d(app)}/collections/votes/${mine.body.id}`)).status,
      ).toBe(403);
      const theirs = await call(t, friend, "POST", `${d(app)}/collections/votes`, { v: 2 });
      expect(
        (await call(t, owner, "DELETE", `${d(app)}/collections/votes/${theirs.body.id}`)).status,
      ).toBe(200);
    });

    it("JSON 객체만, 8KB 까지", async () => {
      const { t, owner, app } = await setup();
      const p = `${d(app)}/collections/votes`;
      expect((await call(t, owner, "POST", p, [1, 2])).status).toBe(400);
      expect((await call(t, owner, "POST", p, "글")).status).toBe(400);
      expect((await call(t, owner, "POST", p, { s: "x".repeat(RECORD_MAX_BYTES) })).status).toBe(
        413,
      );
    });

    it("예약 이름(_ 로 시작)·틀린 이름은 없는 것으로 봄 — 점수판을 컬렉션으로 열 수 없음", async () => {
      const { t, owner, app } = await setup();
      await call(t, owner, "POST", `${d(app)}/scores/game`, { score: 10 });
      for (const name of ["_scores:game", "_x", "a b", "a.b", "x".repeat(41)]) {
        const p = `${d(app)}/collections/${encodeURIComponent(name)}`;
        expect((await call(t, owner, "GET", p)).status, name).toBe(404);
        expect((await call(t, owner, "POST", p, { score: 1e9 })).status, name).toBe(404);
      }
    });

    it("공간 밖 사람은 404, 다른 앱의 recordId 로는 못 고침", async () => {
      const { t, owner, outsider, app, otherApp } = await setup();
      expect((await call(t, outsider, "GET", `${d(app)}/collections/votes`)).status).toBe(404);
      expect((await call(t, outsider, "POST", `${d(app)}/collections/votes`, {})).status).toBe(404);
      const theirs = await call(t, outsider, "POST", `${d(otherApp)}/collections/votes`, {
        v: 1,
      });
      const p = `${d(app)}/collections/votes/${theirs.body.id}`;
      expect((await call(t, owner, "PATCH", p, { v: 2 })).status).toBe(404);
      expect((await call(t, owner, "DELETE", p)).status).toBe(404);
    });
  });

  describe("localStorage 대체품(local)", () => {
    it("사람마다 따로 저장하고 본인 것만 읽음, 빈 객체면 지움", async () => {
      const { t, owner, friend, app } = await setup();
      const empty = await call(t, owner, "GET", `${d(app)}/local`);
      expect(empty.body).toEqual({ items: {} });

      const put = await call(t, owner, "PUT", `${d(app)}/local`, { items: { best: "12", n: "a" } });
      expect(put.status).toBe(200);
      expect((await call(t, owner, "GET", `${d(app)}/local`)).body.items).toEqual({
        best: "12",
        n: "a",
      });
      expect((await call(t, friend, "GET", `${d(app)}/local`)).body.items).toEqual({});

      // me 범위 kv 와 섞이지 않음
      expect((await call(t, owner, "GET", `${d(app)}/kv/me/storage`)).body.value).toBeNull();

      await call(t, owner, "PUT", `${d(app)}/local`, { items: {} });
      expect((await call(t, owner, "GET", `${d(app)}/local`)).body.items).toEqual({});
    });

    it("값은 문자열만, 256KB 까지", async () => {
      const { t, owner, app } = await setup();
      const p = `${d(app)}/local`;
      expect((await call(t, owner, "PUT", p, { items: { a: 1 } })).status).toBe(400);
      expect((await call(t, owner, "PUT", p, { items: { a: "x" }, extra: 1 })).status).toBe(400);
      const big = "x".repeat(LOCAL_STORAGE_MAX_BYTES);
      expect((await call(t, owner, "PUT", p, { items: { a: big } })).status).toBe(413);
      const fits = "x".repeat(LOCAL_STORAGE_MAX_BYTES - 20);
      expect((await call(t, owner, "PUT", p, { items: { a: fits } })).status).toBe(200);
    });

    it("공간 밖 사람·HTML 이 아닌 앱은 404", async () => {
      const { t, owner, outsider, spaceId, app } = await setup();
      expect((await call(t, outsider, "GET", `${d(app)}/local`)).status).toBe(404);
      expect((await call(t, outsider, "PUT", `${d(app)}/local`, { items: {} })).status).toBe(404);
      const qna = await newApp(t, owner, spaceId, "qna");
      expect((await call(t, owner, "GET", `${d(qna)}/local`)).status).toBe(404);
      expect((await call(t, owner, "GET", `${d(qna)}/members`)).status).toBe(404);
      expect((await call(t, owner, "GET", `${d(qna)}/scores/game`)).status).toBe(404);
    });

    it("실행 표의 첫 내용은 표를 받은 사람 본인 것만", async () => {
      const { t, owner, friend, app } = await setup();
      await call(t, owner, "PUT", `${d(app)}/local`, { items: { secret: "민지 것" } });
      const open = async (who: Agent) => {
        const r = await call(t, who, "POST", `/v1/apps/${app}/run`, {});
        return (await call(t, null, "GET", `/v1/run/${r.body.ticket}`)).body;
      };
      expect((await open(owner)).local).toEqual({ secret: "민지 것" });
      const f = await open(friend);
      expect(f.local).toEqual({});
      expect(JSON.stringify(f)).not.toContain("민지 것");
    });
  });

  describe("멤버 이름", () => {
    it("지금 공간 멤버 이름과 나인지만(내부 id 없음), 나간 멤버는 빠짐", async () => {
      const { t, owner, friend, spaceId, app } = await setup();
      const third = await login(t, "다니엘", mode);
      await addMember(t, owner, spaceId, third);
      await call(t, third, "POST", `/v1/spaces/${spaceId}/leave`, {});
      const r = await call(t, friend, "GET", `${d(app)}/members`);
      expect(r.status).toBe(200);
      expect(r.body).toEqual({
        members: [
          { name: "민지", isMe: false },
          { name: "하니", isMe: true },
        ],
      });
    });
  });

  describe("점수판", () => {
    it("사람마다 최고 점수만 남기고 같은 점수는 같은 등수", async () => {
      const { t, owner, friend, spaceId, app } = await setup();
      const third = await login(t, "다니엘", mode);
      await addMember(t, owner, spaceId, third);
      const submit = (who: Agent, score: number) =>
        call(t, who, "POST", `${d(app)}/scores/game`, { score });

      expect((await submit(owner, 50)).body).toEqual({ best: 50, improved: true });
      expect((await submit(owner, 30)).body).toEqual({ best: 50, improved: false });
      expect((await submit(owner, 80)).body).toEqual({ best: 80, improved: true });
      t.clock.advanceMs(1000);
      await submit(friend, 80);
      await submit(third, 10);

      const top = await call(t, friend, "GET", `${d(app)}/scores/game`);
      expect(top.status).toBe(200);
      expect(top.body.scores).toEqual([
        { rank: 1, name: "민지", score: 80, isMe: false },
        { rank: 1, name: "하니", score: 80, isMe: true },
        { rank: 3, name: "다니엘", score: 10, isMe: false },
      ]);
      const two = await call(t, friend, "GET", `${d(app)}/scores/game?n=2`);
      expect(two.body.scores).toHaveLength(2);
    });

    it("lowerIsBetter 면 낮을수록 좋음, 순위 방향은 최근 제출을 따르고 order 로 고를 수 있음", async () => {
      const { t, owner, friend, app } = await setup();
      const p = `${d(app)}/scores/reaction`;
      await call(t, owner, "POST", p, { score: 312, lowerIsBetter: true });
      expect((await call(t, owner, "POST", p, { score: 400, lowerIsBetter: true })).body).toEqual({
        best: 312,
        improved: false,
      });
      await call(t, friend, "POST", p, { score: 250, lowerIsBetter: true });
      const top = await call(t, owner, "GET", p);
      expect(top.body.scores.map((s: { score: number }) => s.score)).toEqual([250, 312]);
      const desc = await call(t, owner, "GET", `${p}?order=desc`);
      expect(desc.body.scores.map((s: { score: number }) => s.score)).toEqual([312, 250]);
      expect((await call(t, owner, "GET", `${p}?order=up`)).status).toBe(400);
    });

    it("숫자가 아닌 점수·틀린 이름·공간 밖 사람은 거부", async () => {
      const { t, owner, outsider, app } = await setup();
      const p = `${d(app)}/scores/game`;
      expect((await call(t, owner, "POST", p, { score: "100" })).status).toBe(400);
      expect((await call(t, owner, "POST", p, { score: 1e13 })).status).toBe(400);
      expect((await call(t, owner, "POST", p, {})).status).toBe(400);
      expect((await call(t, owner, "POST", `${d(app)}/scores/_x`, { score: 1 })).status).toBe(404);
      expect((await call(t, outsider, "POST", p, { score: 1 })).status).toBe(404);
      expect((await call(t, outsider, "GET", p)).status).toBe(404);
    });

    it("다른 앱의 점수판과 섞이지 않음", async () => {
      const { t, owner, outsider, app, otherApp } = await setup();
      await call(t, outsider, "POST", `${d(otherApp)}/scores/game`, { score: 999 });
      await call(t, owner, "POST", `${d(app)}/scores/game`, { score: 1 });
      const top = await call(t, owner, "GET", `${d(app)}/scores/game`);
      expect(top.body.scores).toEqual([{ rank: 1, name: "민지", score: 1, isMe: true }]);
    });
  });

  describe("링크 참여자(템플릿 HTML 앱, 2-7 에서 엶)", () => {
    async function linkSetup(visibility: "group" | "public") {
      const s = await setup();
      // 우리가 만든 템플릿 HTML 만 링크 공개 가능(설계 6장). 템플릿 생성은 2-7 이라 여기서는 표시만 바꿈.
      await db
        .update(apps)
        .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
        .where(eq(apps.id, s.app));
      const token = await openLink(s.t, s.owner, s.app, { visibility, nicknameMode: "required" });
      const guest = await joinLink(s.t, mode, token, "손님");
      const g = (method: string, path: string, body?: unknown) =>
        call(s.t, null, method, `/v1/l/${token}/data${path}`, body, guest.headers);
      return { ...s, token, guest, g };
    }

    it("local 은 참여자 본인 것만, 멤버 이름은 자기만 보임", async () => {
      const { t, owner, app, g } = await linkSetup("public");
      await call(t, owner, "PUT", `${d(app)}/local`, { items: { k: "멤버" } });
      expect((await g("GET", "/local")).body.items).toEqual({});
      expect((await g("PUT", "/local", { items: { k: "손님" } })).status).toBe(200);
      expect((await g("GET", "/local")).body.items).toEqual({ k: "손님" });
      expect((await call(t, owner, "GET", `${d(app)}/local`)).body.items).toEqual({ k: "멤버" });
      expect((await g("GET", "/members")).body).toEqual({
        members: [{ name: "손님", isMe: true }],
      });
    });

    it("'그룹에서만 보기'면 참여자는 순위에서 자기 점수만 봄", async () => {
      const { t, owner, app, g } = await linkSetup("group");
      await call(t, owner, "POST", `${d(app)}/scores/game`, { score: 90 });
      await g("POST", "/scores/game", { score: 70 });
      expect((await g("GET", "/scores/game")).body.scores).toEqual([
        { rank: 1, name: "손님", score: 70, isMe: true },
      ]);
      // 멤버는 모두 봄
      expect((await call(t, owner, "GET", `${d(app)}/scores/game`)).body.scores).toHaveLength(2);
    });
  });
});
