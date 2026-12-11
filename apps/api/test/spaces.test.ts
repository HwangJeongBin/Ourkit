import { MAX_SPACE_MEMBERS } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import {
  type Agent,
  type AuthMode,
  type TestApp,
  WEB,
  call,
  createTestApp,
  login,
} from "./helpers";

async function newSpace(t: TestApp, owner: Agent, name = "우리 둘") {
  const r = await call(t, owner, "POST", "/v1/spaces", { name });
  expect(r.status).toBe(201);
  return r.body.id as string;
}

async function invite(t: TestApp, who: Agent, spaceId: string) {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/invites`, {});
  expect(r.status).toBe(201);
  return r.body as { id: string; token: string; url: string };
}

async function join(t: TestApp, who: Agent, token: string) {
  return call(t, who, "POST", `/v1/invites/${token}/accept`, {});
}

// 같은 시나리오를 웹(쿠키)과 앱(Bearer) 양쪽으로 돌립니다.
describe.each(["cookie", "bearer"] as AuthMode[])("그룹 공간 (%s)", (mode) => {
  it("공간 만들기 → 목록에 1인 공간과 함께 보임", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    const id = await newSpace(t, a);
    const r = await call(t, a, "GET", "/v1/spaces");
    expect(r.body.spaces.map((s: { name: string }) => s.name)).toEqual(["내 공간", "우리 둘"]);
    const one = await call(t, a, "GET", `/v1/spaces/${id}`);
    expect(one.body).toMatchObject({ id, myRole: "owner", memberCount: 1, ownerId: a.userId });
  });

  it("공간 이름 검증 (1~30자)", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    expect((await call(t, a, "POST", "/v1/spaces", { name: " " })).status).toBe(400);
    expect((await call(t, a, "POST", "/v1/spaces", { name: "가".repeat(31) })).status).toBe(400);
    expect((await call(t, a, "POST", "/v1/spaces", { name: "a", extra: 1 })).status).toBe(400);
  });

  it("비멤버는 공간의 모든 경로에서 404 (존재를 숨김)", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const stranger = await login(t, "낯선사람", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);

    const attempts = [
      call(t, stranger, "GET", `/v1/spaces/${id}`),
      call(t, stranger, "PATCH", `/v1/spaces/${id}`, { name: "탈취" }),
      call(t, stranger, "GET", `/v1/spaces/${id}/members`),
      call(t, stranger, "POST", `/v1/spaces/${id}/leave`, {}),
      call(t, stranger, "POST", `/v1/spaces/${id}/invites`, {}),
      call(t, stranger, "DELETE", `/v1/spaces/${id}/invites/${inv.id}`),
    ];
    for (const r of await Promise.all(attempts)) {
      expect(r.status).toBe(404);
      expect(r.body.error.code).toBe("not_found");
    }
    const list = await call(t, stranger, "GET", "/v1/spaces");
    expect(list.body.spaces.map((s: { id: string }) => s.id)).not.toContain(id);
  });

  it("UUID 가 아닌 id 는 404", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    expect((await call(t, a, "GET", "/v1/spaces/not-a-uuid")).status).toBe(404);
  });

  it("다른 공간의 초대를 내 공간 경로로 취소할 수 없음", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    const b = await login(t, "준호", mode);
    const s1 = await newSpace(t, a, "A 공간");
    const s2 = await newSpace(t, b, "B 공간");
    const invB = await invite(t, b, s2);
    const r = await call(t, a, "DELETE", `/v1/spaces/${s1}/invites/${invB.id}`);
    expect(r.status).toBe(404);
    // B 의 초대는 여전히 유효
    expect((await call(t, null, "GET", `/v1/invites/${invB.token}`)).status).toBe(200);
  });

  it("초대 → 미리보기(로그인 없이) → 수락 → 멤버 목록", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const guest = await login(t, "준호", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    expect(inv.url).toBe(`${WEB}/i/${inv.token}`);
    expect(inv.token).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const pv = await call(t, null, "GET", `/v1/invites/${inv.token}`);
    expect(pv.status).toBe(200);
    expect(pv.body).toMatchObject({
      spaceName: "우리 둘",
      memberCount: 1,
      maxMembers: MAX_SPACE_MEMBERS,
      invitedBy: "민지",
    });

    const acc = await join(t, guest, inv.token);
    expect(acc.body).toEqual({ spaceId: id, alreadyMember: false });

    const again = await join(t, guest, inv.token);
    expect(again.body).toEqual({ spaceId: id, alreadyMember: true });

    const members = await call(t, guest, "GET", `/v1/spaces/${id}/members`);
    expect(
      members.body.members.map((m: { displayName: string; role: string }) => [
        m.displayName,
        m.role,
      ]),
    ).toEqual([
      ["민지", "owner"],
      ["준호", "member"],
    ]);
  });

  it("로그인하지 않으면 수락 불가 (401)", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    const r = await call(t, null, "POST", `/v1/invites/${inv.token}/accept`, {}, { origin: WEB });
    expect(r.status).toBe(401);
  });

  it("만료된 초대(7일 후)는 미리보기·수락 모두 거부", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const guest = await login(t, "준호", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    t.clock.advanceDays(7);
    const pv = await call(t, null, "GET", `/v1/invites/${inv.token}`);
    expect(pv.status).toBe(404);
    expect(pv.body.error.code).toBe("invite_invalid");
    expect((await join(t, guest, inv.token)).status).toBe(404);
  });

  it("취소된 초대는 거부, 취소 권한은 소유자 또는 만든 사람", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const m1 = await login(t, "준호", mode);
    const m2 = await login(t, "서연", mode);
    const guest = await login(t, "도윤", mode);
    const id = await newSpace(t, owner);
    await join(t, m1, (await invite(t, owner, id)).token);
    await join(t, m2, (await invite(t, owner, id)).token);

    // 멤버 m1 이 만든 초대: m2 는 취소 못함, m1 은 가능
    const invM1 = await invite(t, m1, id);
    expect((await call(t, m2, "DELETE", `/v1/spaces/${id}/invites/${invM1.id}`)).status).toBe(403);
    expect((await call(t, m1, "DELETE", `/v1/spaces/${id}/invites/${invM1.id}`)).status).toBe(200);
    expect((await join(t, guest, invM1.token)).status).toBe(404);

    // 소유자는 남이 만든 초대도 취소 가능
    const invM2 = await invite(t, m2, id);
    expect((await call(t, owner, "DELETE", `/v1/spaces/${id}/invites/${invM2.id}`)).status).toBe(
      200,
    );
    expect((await call(t, null, "GET", `/v1/invites/${invM2.token}`)).status).toBe(404);
  });

  it("이름 변경은 소유자만", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const m = await login(t, "준호", mode);
    const id = await newSpace(t, owner);
    await join(t, m, (await invite(t, owner, id)).token);
    expect((await call(t, m, "PATCH", `/v1/spaces/${id}`, { name: "바꿈" })).status).toBe(403);
    const ok = await call(t, owner, "PATCH", `/v1/spaces/${id}`, { name: "바꿈" });
    expect(ok.body.name).toBe("바꿈");
  });

  it(`최대 ${MAX_SPACE_MEMBERS}명: 11번째 합류와 가득 찬 뒤의 초대 생성 거부`, async () => {
    const t = createTestApp();
    const owner = await login(t, "주인", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    for (let i = 1; i < MAX_SPACE_MEMBERS; i++) {
      const u = await login(t, `멤버${i}`, mode);
      expect((await join(t, u, inv.token)).status).toBe(200);
    }
    const eleventh = await login(t, "열한번째", mode);
    const r = await join(t, eleventh, inv.token);
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("space_full");

    const more = await call(t, owner, "POST", `/v1/spaces/${id}/invites`, {});
    expect(more.status).toBe(409);
    expect((await call(t, owner, "GET", `/v1/spaces/${id}`)).body.memberCount).toBe(
      MAX_SPACE_MEMBERS,
    );
  });

  it("동시에 여러 명이 수락해도 10명을 넘지 않음", async () => {
    const t = createTestApp();
    const owner = await login(t, "주인", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    for (let i = 1; i <= MAX_SPACE_MEMBERS - 2; i++) {
      await join(t, await login(t, `멤버${i}`, mode), inv.token);
    }
    // 현재 9명, 자리는 1개. 6명이 동시에 수락.
    const racers = await Promise.all([1, 2, 3, 4, 5, 6].map((i) => login(t, `경쟁${i}`, mode)));
    const results = await Promise.all(racers.map((u) => join(t, u, inv.token)));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(5);
    expect((await call(t, owner, "GET", `/v1/spaces/${id}`)).body.memberCount).toBe(
      MAX_SPACE_MEMBERS,
    );
  });

  it("탈퇴하면 접근 불가, 같은 초대로 다시 들어올 수 있음", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const m = await login(t, "준호", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    await join(t, m, inv.token);

    const left = await call(t, m, "POST", `/v1/spaces/${id}/leave`, {});
    expect(left.body).toEqual({ spaceDeleted: false, newOwnerId: null });
    expect((await call(t, m, "GET", `/v1/spaces/${id}`)).status).toBe(404);
    expect((await call(t, m, "GET", `/v1/spaces/${id}/members`)).status).toBe(404);
    expect((await call(t, m, "POST", `/v1/spaces/${id}/invites`, {})).status).toBe(404);
    expect((await call(t, m, "POST", `/v1/spaces/${id}/leave`, {})).status).toBe(404);
    expect((await call(t, owner, "GET", `/v1/spaces/${id}`)).body.memberCount).toBe(1);

    const back = await join(t, m, inv.token);
    expect(back.body).toEqual({ spaceId: id, alreadyMember: false });
    expect((await call(t, m, "GET", `/v1/spaces/${id}`)).body.myRole).toBe("member");
  });

  it("소유자가 나가면 가장 먼저 들어온 멤버가 소유자, 마지막 한 명이 나가면 공간 삭제", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const first = await login(t, "준호", mode);
    const second = await login(t, "서연", mode);
    const id = await newSpace(t, owner);
    const inv = await invite(t, owner, id);
    await join(t, first, inv.token);
    t.clock.advanceDays(1);
    await join(t, second, inv.token);

    const r1 = await call(t, owner, "POST", `/v1/spaces/${id}/leave`, {});
    expect(r1.body).toEqual({ spaceDeleted: false, newOwnerId: first.userId });
    const s = await call(t, first, "GET", `/v1/spaces/${id}`);
    expect(s.body).toMatchObject({ ownerId: first.userId, myRole: "owner", memberCount: 2 });

    await call(t, second, "POST", `/v1/spaces/${id}/leave`, {});
    const last = await call(t, first, "POST", `/v1/spaces/${id}/leave`, {});
    expect(last.body).toEqual({ spaceDeleted: true, newOwnerId: null });

    // 삭제된 공간: 초대도 무효, 예전 멤버가 다시 들어올 수 없음
    expect((await call(t, null, "GET", `/v1/invites/${inv.token}`)).status).toBe(404);
    expect((await join(t, owner, inv.token)).status).toBe(404);
    expect((await call(t, first, "GET", `/v1/spaces/${id}`)).status).toBe(404);
  });
});

// 공간 종류(설계: docs/space-kinds-design.md)
describe.each(["cookie", "bearer"] as AuthMode[])("공간 종류 (%s)", (mode) => {
  it("종류를 골라 만들고, 보내지 않으면 친구·모임, 가입 때 만든 '내 공간'도 친구·모임", async () => {
    const t = createTestApp();
    const a = await login(t, "민지", mode);
    for (const kind of ["couple", "friends", "family", "public"]) {
      const r = await call(t, a, "POST", "/v1/spaces", { name: kind, kind });
      expect(r.status).toBe(201);
      expect(r.body.kind).toBe(kind);
    }
    const old = await call(t, a, "POST", "/v1/spaces", { name: "예전 앱" });
    expect(old.body.kind).toBe("friends");
    const list = await call(t, a, "GET", "/v1/spaces");
    expect(list.body.spaces.map((s: { name: string; kind: string }) => [s.name, s.kind])).toEqual([
      ["내 공간", "friends"],
      ["couple", "couple"],
      ["friends", "friends"],
      ["family", "family"],
      ["public", "public"],
      ["예전 앱", "friends"],
    ]);
    expect((await call(t, a, "POST", "/v1/spaces", { name: "x", kind: "group" })).status).toBe(400);
  });

  it("함께 쓰는 공간끼리는 소유자가 종류를 바꿀 수 있고, 공개 공간과는 서로 바꾸지 않음", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const member = await login(t, "준호", mode);
    const id = await newSpace(t, owner);
    expect((await join(t, member, (await invite(t, owner, id)).token)).status).toBe(200);

    const changed = await call(t, owner, "PATCH", `/v1/spaces/${id}`, { kind: "couple" });
    expect(changed.status).toBe(200);
    expect(changed.body).toMatchObject({ kind: "couple", name: "우리 둘" });
    const renamed = await call(t, owner, "PATCH", `/v1/spaces/${id}`, { name: "우리 셋" });
    expect(renamed.body).toMatchObject({ kind: "couple", name: "우리 셋" });

    expect((await call(t, member, "PATCH", `/v1/spaces/${id}`, { kind: "family" })).status).toBe(
      403,
    );
    expect((await call(t, owner, "PATCH", `/v1/spaces/${id}`, { kind: "public" })).status).toBe(
      400,
    );
    expect((await call(t, owner, "PATCH", `/v1/spaces/${id}`, {})).status).toBe(400);

    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    const r = await call(t, owner, "PATCH", `/v1/spaces/${pub.body.id}`, { kind: "friends" });
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("public_space");
    // 이름은 바꿀 수 있음
    const n = await call(t, owner, "PATCH", `/v1/spaces/${pub.body.id}`, { name: "질문 받아요" });
    expect(n.body).toMatchObject({ kind: "public", name: "질문 받아요" });
  });

  it("공개 공간은 초대를 만들 수 없음", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const pub = await call(t, owner, "POST", "/v1/spaces", { name: "내 질문함", kind: "public" });
    const r = await call(t, owner, "POST", `/v1/spaces/${pub.body.id}/invites`, {});
    expect(r.status).toBe(403);
    expect(r.body.error.code).toBe("public_space");
  });
});
