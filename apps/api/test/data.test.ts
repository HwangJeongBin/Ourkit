import { APP_RECORDS_MAX, RECORD_MAX_BYTES } from "@ourkit/schema";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addMember, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, WEB, call, createTestApp, db, login } from "./helpers";

const col = (appId: string, name: string) => `/v1/apps/${appId}/data/collections/${name}`;
const lcol = (token: string, name: string) => `/v1/l/${token}/data/collections/${name}`;

describe.each(["cookie", "bearer"] as AuthMode[])("앱 데이터 (%s)", (mode) => {
  async function setup(engine: "qna" | "checklist" | "quiz" | "message" = "qna") {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const appId = await newApp(t, owner, spaceId, engine);
    return { t, owner, friend, spaceId, appId };
  }

  // ── 멤버 ──
  it("질문·답변: 멤버는 모두 읽고, 자기 답만 고치며, 만든 사람은 모든 답을 지움", async () => {
    const { t, owner, friend, appId } = await setup("qna");
    const mine = await call(t, friend, "POST", col(appId, "answers"), {
      questionId: "q1",
      text: "하니 답",
    });
    expect(mine.status).toBe(201);
    expect(mine.body).toMatchObject({
      mine: true,
      author: { kind: "member", userId: friend.userId, name: "하니", left: false },
    });
    const id = mine.body.id;

    const list = await call(t, owner, "GET", col(appId, "answers"));
    expect(list.body.records).toHaveLength(1);
    expect(list.body.records[0].mine).toBe(false);

    expect(
      (await call(t, owner, "PATCH", `${col(appId, "answers")}/${id}`, { text: "남의 답" })).status,
    ).toBe(403);
    expect(
      (await call(t, friend, "PATCH", `${col(appId, "answers")}/${id}`, { text: "고친 답" })).body
        .data.text,
    ).toBe("고친 답");
    expect(
      (
        await call(t, friend, "POST", col(appId, "answers"), {
          questionId: "q1",
          text: "x",
          extra: 1,
        })
      ).status,
    ).toBe(400);

    expect((await call(t, owner, "DELETE", `${col(appId, "answers")}/${id}`)).status).toBe(200);
    expect((await call(t, owner, "GET", col(appId, "answers"))).body.records).toHaveLength(0);
  });

  it("나간 멤버의 기록은 남고 '나간 멤버'로 표시", async () => {
    const { t, owner, friend, spaceId, appId } = await setup("qna");
    await call(t, friend, "POST", col(appId, "answers"), { questionId: "q1", text: "안녕" });
    await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {});
    const list = await call(t, owner, "GET", col(appId, "answers"));
    expect(list.body.records[0].author).toMatchObject({ name: "하니", left: true });
  });

  it("커서: after 로 이어 받으면 바뀐 기록과 삭제 표시만 옴", async () => {
    const { t, owner, appId } = await setup("checklist");
    const a = (await call(t, owner, "POST", col(appId, "items"), { text: "우유" })).body.id;
    await call(t, owner, "POST", col(appId, "items"), { text: "빵" });
    const first = await call(t, owner, "GET", col(appId, "items"));
    expect(first.body.records).toHaveLength(2);
    const cursor = first.body.cursor;

    const none = await call(t, owner, "GET", `${col(appId, "items")}?after=${cursor}`);
    expect(none.body).toMatchObject({ records: [], cursor, hasMore: false });

    await call(t, owner, "PATCH", `${col(appId, "items")}/${a}`, { done: true });
    const c = (await call(t, owner, "POST", col(appId, "items"), { text: "계란" })).body.id;
    await call(t, owner, "DELETE", `${col(appId, "items")}/${c}`);
    const next = await call(t, owner, "GET", `${col(appId, "items")}?after=${cursor}`);
    expect(
      next.body.records.map((r: { id: string; deleted: boolean }) => [r.id, r.deleted]),
    ).toEqual([
      [a, false],
      [c, true],
    ]);
    expect(next.body.records[1].data).toEqual({});

    const paged = await call(t, owner, "GET", `${col(appId, "items")}?limit=1`);
    expect(paged.body).toMatchObject({ hasMore: true });
    expect(paged.body.records).toHaveLength(1);
    expect((await call(t, owner, "GET", `${col(appId, "items")}?after=garbage`)).status).toBe(400);
  });

  it("체크리스트: 체크하면 서버가 체크한 사람·시각을 채움", async () => {
    const { t, owner, friend, appId } = await setup("checklist");
    const id = (await call(t, owner, "POST", col(appId, "items"), { text: "우유" })).body.id;
    const r = await call(t, friend, "PATCH", `${col(appId, "items")}/${id}`, { done: true });
    expect(r.body.data).toMatchObject({ text: "우유", done: true, checkedBy: "하니" });
    expect(r.body.data.checkedAt).toEqual(expect.any(String));
    // 클라이언트가 checkedBy 를 직접 넣을 수 없음
    expect(
      (await call(t, friend, "PATCH", `${col(appId, "items")}/${id}`, { checkedBy: "가짜" }))
        .status,
    ).toBe(400);
    const un = await call(t, owner, "PATCH", `${col(appId, "items")}/${id}`, { done: false });
    expect(un.body.data).toMatchObject({ done: false, checkedBy: null, checkedAt: null });
  });

  it("퀴즈: 서버 채점, 1인 1회, 남의 제출은 점수만, 정답은 제출한 본인에게만", async () => {
    const { t, owner, friend, appId } = await setup("quiz");
    const r = await call(t, friend, "POST", col(appId, "submissions"), { choices: [1, 1] });
    expect(r.status).toBe(201);
    expect(r.body.data).toEqual({ choices: [1, 1], correct: [true, false], score: 1, total: 2 });
    expect(r.body.reveal).toEqual({ answers: [1, 0] });

    const again = await call(t, friend, "POST", col(appId, "submissions"), { choices: [1, 0] });
    expect(again.status).toBe(409);
    expect(
      (await call(t, friend, "POST", col(appId, "submissions"), { choices: [1] })).status,
    ).toBe(409);

    // 다른 멤버(만든 사람 아님)가 보면 점수만
    const third = await login(t, "다니", mode);
    const sp = (await call(t, owner, "GET", `/v1/apps/${appId}`)).body.spaceId;
    await addMember(t, owner, sp, third);
    const seen = await call(t, third, "GET", col(appId, "submissions"));
    expect(seen.body.records[0].data).toEqual({ score: 1, total: 2 });
    expect(seen.body.records[0].reveal).toBeNull();
    // 제출 전에는 정답이 어디에도 없음
    expect(JSON.stringify(seen.body)).not.toContain("answers");
    // 만든 사람은 전부 봄
    expect(
      (await call(t, owner, "GET", col(appId, "submissions"))).body.records[0].data.choices,
    ).toEqual([1, 1]);
    // 제출 수정은 불가
    expect(
      (
        await call(t, friend, "PATCH", `${col(appId, "submissions")}/${r.body.id}`, {
          choices: [1, 0],
        })
      ).status,
    ).toBe(403);
  });

  it("kv: shared 는 모두 읽고 만든 사람·편집자만 쓰기, me 는 각자", async () => {
    const { t, owner, friend, appId } = await setup("qna");
    const kv = (s: string, k: string) => `/v1/apps/${appId}/data/kv/${s}/${k}`;
    expect(
      (await call(t, owner, "PUT", kv("shared", "theme"), { value: { color: "pink" } })).status,
    ).toBe(200);
    expect((await call(t, friend, "GET", kv("shared", "theme"))).body).toEqual({
      key: "theme",
      value: { color: "pink" },
    });
    expect((await call(t, friend, "PUT", kv("shared", "theme"), { value: 1 })).status).toBe(403);

    await call(t, friend, "PUT", kv("me", "seen"), { value: 3 });
    expect((await call(t, friend, "GET", kv("me", "seen"))).body.value).toBe(3);
    expect((await call(t, owner, "GET", kv("me", "seen"))).body.value).toBeNull();
    await call(t, friend, "PUT", kv("me", "seen"), { value: null });
    expect((await call(t, friend, "GET", kv("me", "seen"))).body.value).toBeNull();
    expect((await call(t, friend, "GET", kv("me", "bad key!"))).status).toBe(400);
  });

  it("크기·개수 제한: 기록 8KB 넘으면 413, 앱당 기록 수 초과면 409", async () => {
    const { t, owner, appId, spaceId } = await setup("message");
    const big = await call(t, owner, "POST", col(appId, "messages"), {
      text: "가".repeat(1000),
      style: "purple",
    });
    expect(big.status).toBe(201); // 1000자 제한 안이면 8KB 안
    expect(RECORD_MAX_BYTES).toBeGreaterThan(3 * 1000 + 100);
    const kvBig = await call(t, owner, "PUT", `/v1/apps/${appId}/data/kv/me/big`, {
      value: "a".repeat(40_000),
    });
    expect(kvBig.status).toBe(413);

    await db.execute(sql`
      INSERT INTO app_records (app_id, space_id, collection, author_user_id, data)
      SELECT ${appId}, ${spaceId}, 'messages', ${owner.userId}, '{"text":"x"}'::jsonb
      FROM generate_series(1, ${APP_RECORDS_MAX - 1})`);
    const over = await call(t, owner, "POST", col(appId, "messages"), { text: "넘침" });
    expect(over.status).toBe(409);
    expect(over.body.error.code).toBe("quota_exceeded");
  });

  // ── 링크 참여자 ──
  it("링크 미리보기와 참여: 익명 번호, 다시 참여하면 같은 사람", async () => {
    const { t, owner, appId } = await setup("qna");
    const token = await openLink(t, owner, appId);
    const info = await call(t, null, "GET", `/v1/l/${token}`);
    expect(info.body).toMatchObject({
      title: "qna 앱",
      engine: "qna",
      templateId: null,
      visibility: "group",
      nicknameMode: "optional",
      level: null,
      me: null,
    });

    const g1 = await joinLink(t, mode, token);
    const g2 = await joinLink(t, mode, token, "토끼");
    expect([g1.name, g2.name]).toEqual(["익명 1", "토끼"]);
    expect((await gcall(t, g1, "GET", `/v1/l/${token}`)).body.me).toMatchObject({ name: "익명 1" });

    // 같은 참여자가 닉네임을 정하면 번호는 그대로이고 새 토큰을 받음
    const again = await call(
      t,
      null,
      "POST",
      `/v1/l/${token}/join`,
      { nickname: "거북" },
      g1.headers,
    );
    expect(again.status).toBe(200);
    expect(again.body.name).toBe("거북");
    expect((await gcall(t, g1, "GET", `/v1/l/${token}`)).body.me).toBeNull(); // 이전 토큰은 무효
  });

  it("공개 범위 group: 참여자는 자기 답만, 멤버는 모두 봄 / public: 참여자도 모두 봄", async () => {
    const { t, owner, appId } = await setup("qna");
    const token = await openLink(t, owner, appId);
    await call(t, owner, "POST", col(appId, "answers"), { questionId: "q", text: "멤버 답" });
    const g1 = await joinLink(t, mode, token, "토끼");
    const g2 = await joinLink(t, mode, token, "거북");
    const r1 = await gcall(t, g1, "POST", lcol(token, "answers"), {
      questionId: "q",
      text: "토끼 답",
    });
    expect(r1.status).toBe(201);
    expect(r1.body.author).toEqual({
      kind: "participant",
      userId: null,
      name: "토끼",
      left: false,
    });
    await gcall(t, g2, "POST", lcol(token, "answers"), { questionId: "q", text: "거북 답" });

    const g1List = await gcall(t, g1, "GET", lcol(token, "answers"));
    expect(g1List.body.records.map((r: { data: { text: string } }) => r.data.text)).toEqual([
      "토끼 답",
    ]);
    // 남의 답 id 로 직접 접근해도 404
    const g2Id = (await gcall(t, g2, "GET", lcol(token, "answers"))).body.records[0].id;
    expect((await gcall(t, g1, "DELETE", `${lcol(token, "answers")}/${g2Id}`)).status).toBe(404);
    expect((await call(t, owner, "GET", col(appId, "answers"))).body.records).toHaveLength(3);

    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { visibility: "public" });
    expect((await gcall(t, g1, "GET", lcol(token, "answers"))).body.records).toHaveLength(3);
    // 모두 보여도 남의 답은 못 지움
    expect((await gcall(t, g1, "DELETE", `${lcol(token, "answers")}/${g2Id}`)).status).toBe(403);
    // 만든 사람은 참여자 답도 지움
    expect((await call(t, owner, "DELETE", `${col(appId, "answers")}/${g2Id}`)).status).toBe(200);
  });

  it("참여 전 쓰기는 401, 닉네임 필수 링크는 닉네임 없이 참여 불가", async () => {
    const { t, owner, appId } = await setup("quiz");
    const token = await openLink(t, owner, appId);
    expect(
      (
        await call(
          t,
          null,
          "POST",
          lcol(token, "submissions"),
          { choices: [0, 0] },
          mode === "cookie" ? { origin: WEB } : { "x-ourkit-participant": "new" },
        )
      ).status,
    ).toBe(401);
    const noNick = await call(t, null, "POST", `/v1/l/${token}/join`, {}, { origin: WEB });
    expect(noNick.status).toBe(403);
    expect(noNick.body.error.code).toBe("nickname_required");
    const g = await joinLink(t, mode, token, "퀴즈왕");
    const r = await gcall(t, g, "POST", lcol(token, "submissions"), { choices: [1, 0] });
    expect(r.body).toMatchObject({ data: { score: 2, total: 2 }, reveal: { answers: [1, 0] } });
    expect(
      (await gcall(t, g, "POST", lcol(token, "submissions"), { choices: [1, 0] })).status,
    ).toBe(409);
  });

  it("체크리스트 링크 단계: view 는 읽기만, check 는 체크만, check_add 는 추가·내 항목 삭제", async () => {
    const { t, owner, appId } = await setup("checklist");
    const item = (await call(t, owner, "POST", col(appId, "items"), { text: "우유" })).body.id;
    const token = await openLink(t, owner, appId);
    const viewer = await joinLink(t, mode, token);
    expect((await gcall(t, viewer, "GET", lcol(token, "items"))).body.records).toHaveLength(1);
    expect(
      (await gcall(t, viewer, "PATCH", `${lcol(token, "items")}/${item}`, { done: true })).status,
    ).toBe(403);
    expect((await gcall(t, viewer, "POST", lcol(token, "items"), { text: "빵" })).status).toBe(403);

    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { level: "check" });
    // 단계가 올라가 닉네임이 필수가 됐으므로, 닉네임 없는 참여자는 쓰기 불가
    const noNick = await gcall(t, viewer, "PATCH", `${lcol(token, "items")}/${item}`, {
      done: true,
    });
    expect(noNick.body.error.code).toBe("nickname_required");
    const checker = await joinLink(t, mode, token, "토끼");
    const checked = await gcall(t, checker, "PATCH", `${lcol(token, "items")}/${item}`, {
      done: true,
    });
    expect(checked.body.data).toMatchObject({ done: true, checkedBy: "토끼" });
    expect(
      (await gcall(t, checker, "PATCH", `${lcol(token, "items")}/${item}`, { text: "바꿈" }))
        .status,
    ).toBe(403);
    expect((await gcall(t, checker, "POST", lcol(token, "items"), { text: "빵" })).status).toBe(
      403,
    );

    await call(t, owner, "PUT", `/v1/apps/${appId}/link`, { level: "check_add" });
    const mine = await gcall(t, checker, "POST", lcol(token, "items"), { text: "빵" });
    expect(mine.status).toBe(201);
    expect(
      (
        await gcall(t, checker, "PATCH", `${lcol(token, "items")}/${mine.body.id}`, {
          text: "통밀빵",
        })
      ).status,
    ).toBe(200);
    expect((await gcall(t, checker, "DELETE", `${lcol(token, "items")}/${item}`)).status).toBe(403);
    expect(
      (await gcall(t, checker, "DELETE", `${lcol(token, "items")}/${mine.body.id}`)).status,
    ).toBe(200);
  });

  it("참여자 kv: me 는 각자, shared 는 읽기만", async () => {
    const { t, owner, appId } = await setup("qna");
    await call(t, owner, "PUT", `/v1/apps/${appId}/data/kv/shared/theme`, { value: "pink" });
    const token = await openLink(t, owner, appId);
    const g = await joinLink(t, mode, token, "토끼");
    expect((await gcall(t, g, "GET", `/v1/l/${token}/data/kv/shared/theme`)).body.value).toBe(
      "pink",
    );
    expect(
      (await gcall(t, g, "PUT", `/v1/l/${token}/data/kv/shared/theme`, { value: "x" })).status,
    ).toBe(403);
    await gcall(t, g, "PUT", `/v1/l/${token}/data/kv/me/step`, { value: 2 });
    expect((await gcall(t, g, "GET", `/v1/l/${token}/data/kv/me/step`)).body.value).toBe(2);
    expect(
      (await call(t, owner, "GET", `/v1/apps/${appId}/data/kv/me/step`)).body.value,
    ).toBeNull();
  });

  it("빈도 제한: 참여 10회/분, 참여자 쓰기 30회/분 넘으면 429, 시간이 지나면 풀림", async () => {
    const { t, owner, appId } = await setup("message");
    const token = await openLink(t, owner, appId);
    const ip = { "fly-client-ip": "203.0.113.7" };
    for (let i = 0; i < 10; i++) await joinLink(t, mode, token, undefined, ip);
    const blocked = await call(t, null, "POST", `/v1/l/${token}/join`, {}, { origin: WEB, ...ip });
    // 기본 설정은 프록시 헤더를 믿지 않으므로 모두 같은 'unknown' IP 로 묶임
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("rate_limited");

    t.clock.advanceMs(60_000);
    const g = await joinLink(t, mode, token);
    for (let i = 0; i < 30; i++) {
      expect((await gcall(t, g, "POST", lcol(token, "messages"), { text: `${i}` })).status).toBe(
        201,
      );
    }
    expect((await gcall(t, g, "POST", lcol(token, "messages"), { text: "넘침" })).status).toBe(429);
    // 읽기는 제한하지 않음
    expect((await gcall(t, g, "GET", lcol(token, "messages"))).status).toBe(200);
    t.clock.advanceMs(10_000);
    expect((await gcall(t, g, "POST", lcol(token, "messages"), { text: "다시" })).status).toBe(201);
  });

  it("빈도 제한: 프록시 헤더를 믿도록 설정하면 IP 별로 따로 셈", async () => {
    const t = createTestApp({ env: { TRUST_PROXY_HEADER: "Fly-Client-IP" } });
    const owner = await login(t, "민지", mode);
    const spaceId = await newSpace(t, owner);
    const appId = await newApp(t, owner, spaceId, "message");
    const token = await openLink(t, owner, appId);
    for (let i = 0; i < 10; i++)
      await joinLink(t, mode, token, undefined, { "fly-client-ip": "198.51.100.1" });
    expect(
      (
        await call(
          t,
          null,
          "POST",
          `/v1/l/${token}/join`,
          {},
          { origin: WEB, "fly-client-ip": "198.51.100.1" },
        )
      ).status,
    ).toBe(429);
    await joinLink(t, mode, token, undefined, { "fly-client-ip": "198.51.100.2" });
  });
});

describe("링크 참여자 CSRF", () => {
  it("쿠키로만 보낸 참여자 쓰기는 Origin 이 없으면 거부, 헤더로 보내면 허용", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", "cookie");
    const spaceId = await newSpace(t, owner);
    const appId = await newApp(t, owner, spaceId, "message");
    const token = await openLink(t, owner, appId);
    const g = await joinLink(t, "cookie", token);
    const noOrigin = await call(
      t,
      null,
      "POST",
      lcol(token, "messages"),
      { text: "x" },
      { cookie: g.headers.cookie as string },
    );
    expect(noOrigin.status).toBe(403);
    const evil = await call(
      t,
      null,
      "POST",
      lcol(token, "messages"),
      { text: "x" },
      { cookie: g.headers.cookie as string, origin: "https://evil.example" },
    );
    expect(evil.status).toBe(403);
    const viaHeader = await call(
      t,
      null,
      "POST",
      lcol(token, "messages"),
      { text: "x" },
      { "x-ourkit-participant": g.secret },
    );
    expect(viaHeader.status).toBe(201);
  });
});
