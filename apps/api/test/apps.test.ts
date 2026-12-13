import { describe, expect, it } from "vitest";
import { QUIZ, addMember, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, call, createTestApp, login } from "./helpers";

// 앱·편집자·링크 설정 권한. 웹(쿠키)과 앱(Bearer) 양쪽으로 돌립니다.
describe.each(["cookie", "bearer"] as AuthMode[])("앱 권한 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const third = await login(t, "다니", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    await addMember(t, owner, spaceId, third);
    return { t, owner, friend, third, spaceId };
  }

  it("멤버는 누구나 앱을 만들 수 있고, 목록에 내 역할이 보임", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const appId = await newApp(t, friend, spaceId);
    const mine = await call(t, friend, "GET", `/v1/spaces/${spaceId}/apps`);
    expect(mine.body.apps).toHaveLength(1);
    expect(mine.body.apps[0]).toMatchObject({ id: appId, myRole: "creator", linkEnabled: false });
    const others = await call(t, owner, "GET", `/v1/spaces/${spaceId}/apps`);
    expect(others.body.apps[0].myRole).toBe("member");
  });

  it("공간 목록·공간 정보에 지우지 않은 앱 수가 보임", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const appCount = async () => {
      const list = await call(t, friend, "GET", "/v1/spaces");
      const one = list.body.spaces.find((s: { id: string }) => s.id === spaceId);
      const got = await call(t, friend, "GET", `/v1/spaces/${spaceId}`);
      expect(got.body.appCount).toBe(one.appCount);
      return one.appCount;
    };
    expect(await appCount()).toBe(0);
    const first = await newApp(t, owner, spaceId);
    await newApp(t, friend, spaceId);
    expect(await appCount()).toBe(2);
    expect((await call(t, owner, "DELETE", `/v1/apps/${first}`)).status).toBe(200);
    expect(await appCount()).toBe(1);
  });

  it("공간 앱 목록에 테마(대표 이모지·색)가 보이고, 안 고르면 기본 테마", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const theme = { preset: "sky", accent: "blue", emoji: "🎈" };
    const themed = await newApp(t, owner, spaceId, "checklist", { config: { theme } });
    const plain = await newApp(t, owner, spaceId, "checklist");
    const list = await call(t, friend, "GET", `/v1/spaces/${spaceId}/apps`);
    const byId = (id: string) => list.body.apps.find((a: { id: string }) => a.id === id);
    expect(byId(themed).theme).toEqual(theme);
    expect(byId(plain).theme).toEqual({ preset: "cream", accent: "coral", emoji: "✨" });
  });

  it("수정은 만든 사람·편집자만, 삭제는 만든 사람만", async () => {
    const { t, owner, friend, third, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId);
    expect(
      (await call(t, friend, "PATCH", `/v1/apps/${appId}`, { version: 1, title: "x" })).status,
    ).toBe(403);

    expect((await call(t, friend, "PUT", `/v1/apps/${appId}/editors/${third.userId}`)).status).toBe(
      403,
    );
    expect((await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${friend.userId}`)).status).toBe(
      200,
    );
    const eds = await call(t, third, "GET", `/v1/apps/${appId}/editors`);
    expect(eds.body.editors.map((e: { userId: string }) => e.userId)).toEqual([friend.userId]);

    const r = await call(t, friend, "PATCH", `/v1/apps/${appId}`, {
      version: 1,
      title: "바뀐 제목",
    });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ title: "바뀐 제목", version: 2, myRole: "editor" });

    // 편집자도 삭제·링크 설정·편집자 지정은 못 함
    expect((await call(t, friend, "DELETE", `/v1/apps/${appId}`)).status).toBe(403);
    expect((await call(t, friend, "PUT", `/v1/apps/${appId}/link`, { enabled: true })).status).toBe(
      403,
    );
    expect((await call(t, friend, "PUT", `/v1/apps/${appId}/editors/${third.userId}`)).status).toBe(
      403,
    );

    expect((await call(t, owner, "DELETE", `/v1/apps/${appId}`)).status).toBe(200);
    expect((await call(t, owner, "GET", `/v1/apps/${appId}`)).status).toBe(404);
    expect((await call(t, owner, "GET", `/v1/spaces/${spaceId}/apps`)).body.apps).toHaveLength(0);
  });

  it("편집자는 같은 공간의 현재 멤버만 지정할 수 있음", async () => {
    const { t, owner, third, spaceId } = await setup();
    const outsider = await login(t, "남", mode);
    const appId = await newApp(t, owner, spaceId);
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${outsider.userId}`)).status,
    ).toBe(404);
    expect((await call(t, owner, "PUT", `/v1/apps/${appId}/editors/not-a-uuid`)).status).toBe(404);
    expect((await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${owner.userId}`)).status).toBe(
      400,
    );
    await call(t, third, "POST", `/v1/spaces/${spaceId}/leave`, {});
    expect((await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${third.userId}`)).status).toBe(
      404,
    );
  });

  it("편집자는 스스로 그만둘 수 있지만 남을 해제할 수는 없음", async () => {
    const { t, owner, friend, third, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId);
    await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${friend.userId}`);
    await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${third.userId}`);
    expect(
      (await call(t, friend, "DELETE", `/v1/apps/${appId}/editors/${third.userId}`)).status,
    ).toBe(403);
    expect(
      (await call(t, friend, "DELETE", `/v1/apps/${appId}/editors/${friend.userId}`)).status,
    ).toBe(200);
    expect((await call(t, friend, "GET", `/v1/apps/${appId}`)).body.myRole).toBe("member");
  });

  it("버전이 다르면 409 로 덮어쓰기를 막음", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId);
    await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${friend.userId}`);
    expect(
      (await call(t, owner, "PATCH", `/v1/apps/${appId}`, { version: 1, title: "A" })).status,
    ).toBe(200);
    const late = await call(t, friend, "PATCH", `/v1/apps/${appId}`, { version: 1, title: "B" });
    expect(late.status).toBe(409);
    expect(late.body.error.code).toBe("conflict");
    expect((await call(t, owner, "GET", `/v1/apps/${appId}`)).body.title).toBe("A");
  });

  it("퀴즈 정답(privateConfig)은 만든 사람·편집자에게만 보임", async () => {
    const { t, owner, friend, third, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId, "quiz");
    await call(t, owner, "PUT", `/v1/apps/${appId}/editors/${friend.userId}`);
    expect((await call(t, owner, "GET", `/v1/apps/${appId}`)).body.privateConfig).toEqual(
      QUIZ.privateConfig,
    );
    expect((await call(t, friend, "GET", `/v1/apps/${appId}`)).body.privateConfig).toEqual(
      QUIZ.privateConfig,
    );
    const member = await call(t, third, "GET", `/v1/apps/${appId}`);
    expect(member.body.privateConfig).toBeNull();
    expect(JSON.stringify(member.body)).not.toContain("answers");
  });

  it("퀴즈 설정 검증: 정답 수·선택지 범위", async () => {
    const { t, owner, spaceId } = await setup();
    const bad = (privateConfig: unknown) =>
      call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
        engine: "quiz",
        title: "q",
        config: QUIZ.config,
        privateConfig,
      });
    expect((await bad({ answers: [1] })).status).toBe(400);
    expect((await bad({ answers: [1, 5] })).status).toBe(400);
    expect((await bad(undefined)).status).toBe(400);
    // 퀴즈가 아닌 엔진은 privateConfig 를 못 씀
    const r = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "qna",
      title: "q",
      privateConfig: { a: 1 },
    });
    expect(r.status).toBe(400);
  });

  it("링크 설정: 멤버는 보기만, 만든 사람만 변경·재발급", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId, "quiz");
    const before = await call(t, friend, "GET", `/v1/apps/${appId}/link`);
    expect(before.body).toMatchObject({
      enabled: false,
      url: null,
      nicknameMode: "required",
      level: null,
    });

    const token = await openLink(t, owner, appId);
    const seen = await call(t, friend, "GET", `/v1/apps/${appId}/link`);
    expect(seen.body).toMatchObject({
      enabled: true,
      token,
      url: `http://localhost:5173/l/${token}`,
    });
    expect((await call(t, friend, "POST", `/v1/apps/${appId}/link/rotate`)).status).toBe(403);

    const rotated = await call(t, owner, "POST", `/v1/apps/${appId}/link/rotate`);
    expect(rotated.status).toBe(200);
    expect(rotated.body.token).not.toBe(token);
    expect((await call(t, null, "GET", `/v1/l/${token}`)).status).toBe(404);
    expect((await call(t, null, "GET", `/v1/l/${rotated.body.token}`)).status).toBe(200);
  });

  it("체크리스트 링크 단계가 '체크하기' 이상이면 닉네임은 필수로 맞춰짐", async () => {
    const { t, owner, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId, "checklist");
    const r = await call(t, owner, "PUT", `/v1/apps/${appId}/link`, {
      enabled: true,
      level: "check",
      nicknameMode: "off",
    });
    expect(r.body).toMatchObject({ level: "check", nicknameMode: "required" });
    const qna = await newApp(t, owner, spaceId, "qna");
    expect((await call(t, owner, "PUT", `/v1/apps/${qna}/link`, { level: "check" })).status).toBe(
      400,
    );
  });

  it("나간 멤버: 편집자 권한 삭제, 그가 만든 앱은 공간 소유자에게 넘어감", async () => {
    const { t, owner, friend, third, spaceId } = await setup();
    const friendsApp = await newApp(t, friend, spaceId);
    const ownersApp = await newApp(t, owner, spaceId);
    await call(t, owner, "PUT", `/v1/apps/${ownersApp}/editors/${third.userId}`);
    await call(t, friend, "PUT", `/v1/apps/${friendsApp}/editors/${owner.userId}`);

    expect((await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    const moved = await call(t, owner, "GET", `/v1/apps/${friendsApp}`);
    expect(moved.body).toMatchObject({ creatorId: owner.userId, myRole: "creator" });
    // 새 만든 사람의 중복 편집자 행은 정리됨
    expect((await call(t, owner, "GET", `/v1/apps/${friendsApp}/editors`)).body.editors).toEqual(
      [],
    );
    expect((await call(t, friend, "GET", `/v1/apps/${friendsApp}`)).status).toBe(404);

    expect((await call(t, third, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect((await call(t, owner, "GET", `/v1/apps/${ownersApp}/editors`)).body.editors).toEqual([]);
  });

  it("소유자가 나가면 그의 앱은 새 소유자에게 넘어감", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const appId = await newApp(t, owner, spaceId);
    await call(t, owner, "POST", `/v1/spaces/${spaceId}/leave`, {});
    expect((await call(t, friend, "GET", `/v1/apps/${appId}`)).body.myRole).toBe("creator");
  });
});
