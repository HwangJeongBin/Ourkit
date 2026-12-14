import { TEMPLATES } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { QNA, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import { type AuthMode, call, createTestApp, login } from "./helpers";

describe("템플릿·공개 미리보기", () => {
  it("템플릿 목록과 상세는 로그인 없이 볼 수 있음", async () => {
    const t = createTestApp();
    const list = await call(t, null, "GET", "/v1/templates");
    expect(list.status).toBe(200);
    expect(list.body.templates.map((x: { id: string }) => x.id)).toEqual(
      TEMPLATES.map((x) => x.id),
    );
    expect(list.body.templates[0].config).toBeUndefined();
    expect(list.body.templates[0].theme).toMatchObject({ emoji: "💞" });
    const one = await call(t, null, "GET", "/v1/templates/about-me");
    expect(one.body).toMatchObject({ engine: "qna", name: "나에 대해 답해줘" });
    expect((await call(t, null, "GET", "/v1/templates/nope")).status).toBe(404);
  });

  it("템플릿 목록의 uses 는 그 템플릿으로 만든 앱 수(지운 앱 제외)", async () => {
    const t = createTestApp();
    const usesOf = async () => {
      const list = await call(t, null, "GET", "/v1/templates");
      return list.body.templates.find((x: { id: string }) => x.id === "about-me").uses as number;
    };
    const before = await usesOf();
    expect(before).toBeGreaterThanOrEqual(0);
    const u = await login(t, "스토어");
    const spaceId = await newSpace(t, u);
    const tpl = TEMPLATES.find((x) => x.id === "about-me");
    const made = await call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "qna",
      templateId: "about-me",
      title: tpl?.title,
      config: tpl?.config,
    });
    expect(made.status).toBe(201);
    expect(await usesOf()).toBe(before + 1);
    await call(t, u, "DELETE", `/v1/apps/${made.body.id}`);
    expect(await usesOf()).toBe(before);
  });

  it("템플릿으로 앱 만들기: 없는 템플릿이나 엔진이 다르면 400", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const tpl = TEMPLATES.find((x) => x.id === "couple-questions");
    const ok = await call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "qna",
      templateId: "couple-questions",
      title: tpl?.title,
      config: tpl?.config,
    });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ templateId: "couple-questions", config: tpl?.config });
    for (const [engine, templateId] of [
      ["qna", "nope"],
      ["checklist", "about-me"],
    ]) {
      const bad = await call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, {
        engine,
        templateId,
        title: "x",
        config: QNA,
      });
      expect(bad.status).toBe(400);
    }
  });

  it("공개 미리보기는 켜진 링크의 제목·안내·이모지만 주고 기록은 담지 않음", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const appId = await newApp(t, u, spaceId, "qna", {
      title: "나에 대해",
      config: { ...QNA, theme: { preset: "mint", accent: "teal", emoji: "🐰" } },
    });
    await call(t, u, "POST", `/v1/apps/${appId}/data/collections/answers`, {
      questionId: "q1",
      text: "비밀 답변",
    });
    const token = await openLink(t, u, appId);
    const r = await call(t, null, "GET", `/v1/public/l/${token}/preview`);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({
      title: "나에 대해",
      description: "답해 주세요",
      emoji: "🐰",
      engine: "qna",
      theme: "mint",
    });
    expect(JSON.stringify(r.body)).not.toContain("비밀 답변");

    await call(t, u, "PUT", `/v1/apps/${appId}/link`, { enabled: false });
    expect((await call(t, null, "GET", `/v1/public/l/${token}/preview`)).status).toBe(404);
    expect((await call(t, null, "GET", "/v1/public/l/bad/preview")).status).toBe(404);
  });
});

describe("질문·답변 설정", () => {
  it("질문이 없거나 id 가 겹치거나 테마가 틀리면 400, 테마는 기본값으로 채움", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const create = (config: unknown) =>
      call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, { engine: "qna", title: "q", config });
    expect((await create({ questions: [] })).status).toBe(400);
    expect(
      (
        await create({
          questions: [
            { id: "a", text: "1" },
            { id: "a", text: "2" },
          ],
        })
      ).status,
    ).toBe(400);
    expect((await create({ questions: [{ id: "A B", text: "1" }] })).status).toBe(400);
    expect(
      (
        await create({
          questions: [{ id: "a", text: "1" }],
          theme: { preset: "neon", accent: "coral", emoji: "x" },
        })
      ).status,
    ).toBe(400);
    expect((await create({ questions: [{ id: "a", text: "1" }], script: "<x>" })).status).toBe(400);
    const ok = await create({ questions: [{ id: "a", text: "1" }] });
    expect(ok.body.config).toEqual({
      intro: "",
      questions: [{ id: "a", text: "1" }],
      theme: { preset: "cream", accent: "coral", emoji: "✨" },
    });
  });
});

describe.each(["cookie", "bearer"] as AuthMode[])("질문·답변 흐름 (%s)", (mode) => {
  it("없는 질문에는 답할 수 없음", async () => {
    const t = createTestApp();
    const u = await login(t, "민지", mode);
    const spaceId = await newSpace(t, u);
    const appId = await newApp(t, u, spaceId, "qna");
    const r = await call(t, u, "POST", `/v1/apps/${appId}/data/collections/answers`, {
      questionId: "zz",
      text: "답",
    });
    expect(r.status).toBe(400);
    const token = await openLink(t, u, appId);
    const g = await joinLink(t, mode, token);
    expect(
      (
        await gcall(t, g, "POST", `/v1/l/${token}/data/collections/answers`, {
          questionId: "zz",
          text: "답",
        })
      ).status,
    ).toBe(400);
  });

  it("그룹에서만 보기 → 모두에게 공개 전환이 즉시 반영", async () => {
    const t = createTestApp();
    const u = await login(t, "민지", mode);
    const spaceId = await newSpace(t, u);
    const appId = await newApp(t, u, spaceId, "qna");
    const token = await openLink(t, u, appId);
    const g1 = await joinLink(t, mode, token, "토끼");
    const g2 = await joinLink(t, mode, token);
    const lcol = `/v1/l/${token}/data/collections/answers`;
    await gcall(t, g1, "POST", lcol, { questionId: "q1", text: "토끼 답" });
    expect((await gcall(t, g2, "GET", lcol)).body.records).toHaveLength(0);
    const owner = await call(t, u, "GET", `/v1/apps/${appId}/data/collections/answers`);
    expect(owner.body.records[0]).toMatchObject({
      data: { questionId: "q1", text: "토끼 답" },
      author: { kind: "participant", name: "토끼", userId: null },
    });

    await call(t, u, "PUT", `/v1/apps/${appId}/link`, { visibility: "public" });
    const seen = await gcall(t, g2, "GET", lcol);
    expect(seen.body.records.map((x: { data: { text: string } }) => x.data.text)).toEqual([
      "토끼 답",
    ]);
  });
});
