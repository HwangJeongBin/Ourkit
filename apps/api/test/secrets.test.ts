import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { apps } from "../src/db/schema";
import { addMember, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type Agent, type AuthMode, type TestApp, call, createTestApp, db, login } from "./helpers";

/**
 * HTML 앱 비밀(2-4): 정답 확인(⑦)·잠긴 내용(⑧).
 * 정답·잠긴 내용은 조건 전에는 어떤 응답에도 나오지 않고, 정답 확인은 사람·키마다 분당 10회.
 * 테스트 시계는 2026-12-03T00:00Z 에서 시작합니다.
 */

const SECRETS = {
  answers: { q1: ["제주도", "Jeju Island"], q2: "서울", q3: "부산" },
  locked: {
    letter: { content: "생일 축하해 💌", openAt: "2026-12-05" },
    hint: { content: "힌트는 바다", or: "q1" },
    either: { content: "둘 중 하나", openAt: "2027-01-01T09:00", or: "q3" },
    never: { content: "영원히 비밀" },
  },
};
const HTML = `<!doctype html><html><head></head><body>퀴즈<script type="application/ourkit-secrets">${JSON.stringify(SECRETS)}</script></body></html>`;

async function newSecretApp(t: TestApp, who: Agent, spaceId: string) {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "추억 퀴즈",
    html: HTML,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

const d = (appId: string) => `/v1/apps/${appId}/data`;
const SECRET_WORDS = [
  "제주도",
  "Jeju",
  "서울",
  "부산",
  "생일 축하해",
  "힌트는 바다",
  "영원히 비밀",
  "둘 중 하나",
];

describe.each(["cookie", "bearer"] as AuthMode[])("HTML 앱 비밀 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const app = await newSecretApp(t, owner, spaceId);
    const otherApp = await newSecretApp(t, outsider, otherSpace);
    const check = (who: Agent, appId: string, key: string, answer: unknown) =>
      call(t, who, "POST", `${d(appId)}/secrets/${key}/check`, { answer });
    const locked = (who: Agent, appId: string, key: string) =>
      call(t, who, "GET", `${d(appId)}/locked/${key}`);
    return { t, owner, friend, outsider, spaceId, app, otherApp, check, locked };
  }

  it("정답 확인: 공백·대소문자를 무시하고 여러 정답 허용, 답은 돌려주지 않음", async () => {
    const { friend, app, check } = await setup();
    for (const [key, answer, correct] of [
      ["q1", "제주도", true],
      ["q1", " 제주 도 ", true],
      ["q1", "jeju island", true],
      ["q1", "JEJUISLAND", true],
      ["q1", "제주", false],
      ["q1", "", false],
      ["q1", "   ", false],
      ["q2", "서울", true],
    ] as const) {
      const r = await check(friend, app, key, answer);
      expect(r.status, `${key} ${answer}`).toBe(200);
      expect(r.body, `${key} ${answer}`).toEqual({ correct });
    }
  });

  it("없는 키는 404, 답이 문자열이 아니면 400", async () => {
    const { friend, app, check } = await setup();
    expect((await check(friend, app, "q9", "x")).status).toBe(404);
    expect((await check(friend, app, "letter", "x")).status).toBe(404);
    expect((await check(friend, app, "q1", 1)).status).toBe(400);
    expect((await check(friend, app, "q1", "x".repeat(501))).status).toBe(400);
  });

  it("정답이 비어 있는 문제(AI가 자주 내는 모양)도 올릴 수 있고, 어떤 답도 틀림", async () => {
    const { t, owner, friend, spaceId, check } = await setup();
    const html = `<p>퀴즈</p><script type="application/ourkit-secrets">${JSON.stringify({ answers: { q1: [], q2: "", q3: ["  ", "제주"] } })}</script>`;
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "빈 정답",
      html,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.id as string;
    for (const [key, answer, correct] of [
      ["q1", "", false],
      ["q1", "아무거나", false],
      ["q2", "", false],
      ["q3", "", false],
      ["q3", "제주", true],
    ] as const) {
      const c = await check(friend, id, key, answer);
      expect(c.status, `${key} ${answer}`).toBe(200);
      expect(c.body, `${key} ${answer}`).toEqual({ correct });
    }
  });

  it("정답 확인은 사람·키마다 분당 10회, 1분 지나면 다시", async () => {
    const { t, owner, friend, app, check } = await setup();
    for (let i = 0; i < 10; i++) {
      expect((await check(friend, app, "q1", `오답${i}`)).status).toBe(200);
    }
    const blocked = await check(friend, app, "q1", "제주도");
    expect(blocked.status).toBe(429);
    expect(JSON.stringify(blocked.body)).not.toContain("correct");
    // 다른 키, 다른 사람은 따로 셈
    expect((await check(friend, app, "q2", "서울")).status).toBe(200);
    expect((await check(owner, app, "q1", "제주도")).status).toBe(200);
    t.clock.advanceMs(60_000);
    expect((await check(friend, app, "q1", "제주도")).body).toEqual({ correct: true });
  });

  it("날짜로 잠긴 내용: 시간대가 없으면 한국 시간, 열리기 전에는 내용 없이 열리는 때만", async () => {
    const { t, friend, app, locked } = await setup();
    const before = await locked(friend, app, "letter");
    expect(before.status).toBe(200);
    // 2026-12-05 00:00 KST
    expect(before.body).toEqual({ open: false, until: "2026-12-04T15:00:00.000Z", needs: null });
    t.clock.advanceDays(1); // 12-04 00:00Z = 09:00 KST, 아직
    expect((await locked(friend, app, "letter")).body.open).toBe(false);
    t.clock.advanceMs(15 * 60 * 60 * 1000); // 12-04 15:00Z = 12-05 00:00 KST
    expect((await locked(friend, app, "letter")).body).toEqual({
      open: true,
      content: "생일 축하해 💌",
    });
    // 조건이 없는 잠금은 열리지 않음
    expect((await locked(friend, app, "never")).body).toEqual({
      open: false,
      until: null,
      needs: null,
    });
    expect((await locked(friend, app, "q1")).status).toBe(404);
  });

  it("정답으로 잠긴 내용: 맞힌 사람에게만 열림, 틀린 답·다른 앱에서 맞힌 것은 소용없음", async () => {
    const { owner, friend, app, otherApp, outsider, check, locked } = await setup();
    expect((await locked(friend, app, "hint")).body).toEqual({
      open: false,
      until: null,
      needs: "q1",
    });
    await check(friend, app, "q1", "제주");
    expect((await locked(friend, app, "hint")).body.open).toBe(false);
    // 남의 공간 앱에서 같은 키를 맞혀도 이 앱과는 상관없음
    await check(outsider, otherApp, "q1", "제주도");
    expect((await check(friend, app, "q1", "제주도")).body).toEqual({ correct: true });
    expect((await locked(friend, app, "hint")).body).toEqual({
      open: true,
      content: "힌트는 바다",
    });
    // 같은 공간의 다른 사람은 아직 잠김
    expect((await locked(owner, app, "hint")).body.open).toBe(false);
    // 다시 맞혀도 문제없음
    expect((await check(friend, app, "q1", "제주도")).body).toEqual({ correct: true });
    // 날짜·정답 둘 다 있으면 먼저 오는 쪽
    expect((await locked(friend, app, "either")).body).toEqual({
      open: false,
      until: "2027-01-01T00:00:00.000Z",
      needs: "q3",
    });
    await check(friend, app, "q3", "부산");
    expect((await locked(friend, app, "either")).body.open).toBe(true);
  });

  it("비밀은 앱 정보·실행 표·목록 어디에도 없음, 공간 밖·다른 엔진은 404", async () => {
    const { t, owner, friend, outsider, spaceId, app, check, locked } = await setup();
    const responses = [
      await call(t, friend, "GET", `/v1/apps/${app}`),
      await call(t, friend, "GET", `/v1/spaces/${spaceId}/apps`),
    ];
    const ticket = await call(t, friend, "POST", `/v1/apps/${app}/run`, {});
    expect(ticket.status).toBe(200);
    responses.push(await call(t, null, "GET", `/v1/run/${ticket.body.ticket}`));
    for (const r of responses) {
      expect(r.status).toBe(200);
      const text = JSON.stringify(r.body);
      for (const w of SECRET_WORDS) expect(text, w).not.toContain(w);
      expect(text).not.toContain("ourkit-secrets");
    }

    expect((await check(outsider, app, "q1", "제주도")).status).toBe(404);
    expect((await locked(outsider, app, "letter")).status).toBe(404);
    const qna = await newApp(t, owner, spaceId, "qna");
    expect((await check(owner, qna, "q1", "x")).status).toBe(404);
    expect((await locked(owner, qna, "letter")).status).toBe(404);
  });

  it("링크 참여자도 같은 규칙, 맞힌 기록은 참여자 본인 것", async () => {
    const { t, owner, app, locked } = await setup();
    await db
      .update(apps)
      .set({ config: sql`jsonb_set(${apps.config}, '{source}', '"template:test"')` })
      .where(eq(apps.id, app));
    const token = await openLink(t, owner, app, { visibility: "public", nicknameMode: "required" });
    const guest = await joinLink(t, mode, token, "손님");
    const g = (method: string, path: string, body?: unknown) =>
      call(t, null, method, `/v1/l/${token}/data${path}`, body, guest.headers);

    expect((await g("GET", "/locked/hint")).body.open).toBe(false);
    expect((await g("POST", "/secrets/q1/check", { answer: "제주도" })).body).toEqual({
      correct: true,
    });
    expect((await g("GET", "/locked/hint")).body).toEqual({ open: true, content: "힌트는 바다" });
    expect((await locked(owner, app, "hint")).body.open).toBe(false);
    for (let i = 0; i < 9; i++) await g("POST", "/secrets/q2/check", { answer: "x" });
    expect((await g("POST", "/secrets/q2/check", { answer: "x" })).status).toBe(200);
    expect((await g("POST", "/secrets/q2/check", { answer: "x" })).status).toBe(429);
  });
});
