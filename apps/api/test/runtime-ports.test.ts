import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src/db/client";
import { type AppChange, noLiveHub } from "../src/lib/live";
import type { Database } from "../src/types";
import { joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { TEST_DATABASE_URL } from "./db-url";
import { type TestApp, call, createTestApp, login } from "./helpers";

/**
 * 런타임 어댑터가 기대는 약속을 검사합니다.
 * - 요청마다 DB 를 열고, 응답 뒤 반드시 닫는다(Workers 는 요청 사이에 연결을 함께 쓸 수 없음).
 * - 주요 요청의 DB 왕복 수에 상한을 둔다(Workers ↔ DB 거리가 멀수록 왕복 하나가 비쌈).
 * - 쓰기가 성공했을 때만 변경 알림을 낸다.
 */

const counted = createDb(TEST_DATABASE_URL, {
  max: 5,
  onQuery: () => {
    queries++;
  },
});
let queries = 0;
afterAll(() => counted.close());

function countingApp() {
  const sessions = { opened: 0, closed: 0 };
  const changes: AppChange[] = [];
  const database: Database = {
    open() {
      sessions.opened++;
      return {
        db: counted.db,
        close: async () => {
          sessions.closed++;
        },
      };
    },
  };
  const t = createTestApp({
    deps: { database, live: { ...noLiveHub, publish: (c) => void changes.push(c) } },
  });
  return { t, sessions, changes };
}

/** 요청 하나가 DB 에 보낸 쿼리 수(트랜잭션의 BEGIN·COMMIT 포함) */
async function roundTrips(fn: () => Promise<{ status: number }>, expectStatus: number) {
  queries = 0;
  const r = await fn();
  expect(r.status).toBe(expectStatus);
  return queries;
}

async function setup(t: TestApp) {
  const u = await login(t, "민지", "bearer");
  const spaceId = await newSpace(t, u);
  const appId = await newApp(t, u, spaceId, "qna");
  const token = await openLink(t, u, appId);
  const g = await joinLink(t, "bearer", token, "손님");
  return { u, appId, token, g };
}

describe("요청 단위 DB 연결", () => {
  it("/v1 요청마다 한 번 열고 한 번 닫음. 오류 응답이어도 닫음", async () => {
    const { t, sessions } = countingApp();
    await call(t, null, "GET", "/v1/templates");
    await call(t, null, "GET", "/v1/me"); // 401
    await call(t, null, "GET", "/v1/l/AAAAAAAAAAAAAAAAAAAAAA"); // 404
    expect(sessions).toEqual({ opened: 3, closed: 3 });
  });

  it("/health 는 DB 를 열지 않음", async () => {
    const { t, sessions } = countingApp();
    const r = await t.app.request("/health");
    expect(r.status).toBe(200);
    expect(sessions.opened).toBe(0);
  });
});

describe("DB 왕복 수 상한", () => {
  it("멤버 읽기·쓰기, 링크 참여자 읽기·쓰기", async () => {
    const { t } = countingApp();
    const { u, appId, token, g } = await setup(t);
    const member = `/v1/apps/${appId}/data/collections/answers`;
    const link = `/v1/l/${token}/data/collections/answers`;
    const gcall = (method: string, path: string, body?: unknown) =>
      call(t, null, method, path, body, g.headers);

    // 세션 확인 1 + 접근 확인 1 + 목록 1
    expect(await roundTrips(() => call(t, u, "GET", member), 200)).toBe(3);
    // 링크 정보: 링크·앱·참여자를 한 번에
    expect(await roundTrips(() => gcall("GET", `/v1/l/${token}`), 200)).toBe(1);
    // 링크 참여자 목록: 링크+참여자 1 + 목록 1
    expect(await roundTrips(() => gcall("GET", link), 200)).toBe(2);

    const memberWrite = await roundTrips(
      () => call(t, u, "POST", member, { questionId: "q1", text: "안녕" }),
      201,
    );
    const guestWrite = await roundTrips(
      () => gcall("POST", link, { questionId: "q1", text: "반가워" }),
      201,
    );
    // 쓰기는 트랜잭션(BEGIN·잠금·개수 확인·INSERT·COMMIT) 때문에 더 많습니다. 늘어나면 알 수 있게 상한을 둡니다.
    expect(memberWrite).toBeLessThanOrEqual(8);
    expect(guestWrite).toBeLessThanOrEqual(7);
  });
});

describe("변경 알림", () => {
  it("기록·kv 쓰기가 성공하면 appId·spaceId 와 함께 알림, 읽기와 실패한 쓰기는 알리지 않음", async () => {
    const { t, changes } = countingApp();
    const { u, appId, token } = await setup(t);
    const member = `/v1/apps/${appId}/data/collections/answers`;
    const add = await call(t, u, "POST", member, { questionId: "q1", text: "안녕" });
    expect(add.status).toBe(201);
    await call(t, u, "GET", member);
    await call(t, u, "POST", member, { nope: true }); // 400
    await call(t, null, "POST", `/v1/l/${token}/data/collections/answers`, {
      questionId: "q1",
      text: "x",
    }); // 참여자 없음
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ appId, target: "records", name: "answers" });
    expect(changes[0]?.spaceId).toMatch(/^[0-9a-f-]{36}$/);

    const del = await call(t, u, "DELETE", `${member}/${add.body.id}`);
    expect(del.status).toBe(200);
    expect(changes).toHaveLength(2);
  });
});
