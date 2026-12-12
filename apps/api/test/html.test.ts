import { randomBytes } from "node:crypto";
import { HTML_VERSIONS_KEPT, SPACE_HTML_MAX_BYTES, TEMPLATES } from "@ourkit/schema";
import { HTML_TEMPLATES } from "@ourkit/schema/html-templates";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { appHtmlVersions } from "../src/db/schema";
import { addMember, newApp, newSpace } from "./app-helpers";
import { type Agent, type AuthMode, type TestApp, call, createTestApp, db, login } from "./helpers";

const SECRET_WORD = "제주도비밀정답";
const LETTER = "몰래쓴편지내용";
const secretsBlock = `<script type="application/ourkit-secrets">
{ "answers": { "q1": ["${SECRET_WORD}", "제주"] },
  "locked": { "letter": { "content": "${LETTER}", "openAt": "2027-05-01" } } }
</script>`;
const page = (body: string, extra = "") =>
  `<!doctype html><html><head><title>앱</title></head><body>${body}${extra}</body></html>`;

async function newHtmlApp(
  t: TestApp,
  who: Agent,
  spaceId: string,
  html = page("v1", secretsBlock),
) {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "추억 퀴즈",
    html,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; version: number; config: Record<string, unknown> };
}

const upload = (t: TestApp, who: Agent, appId: string, version: number, html: string) =>
  call(t, who, "PUT", `/v1/apps/${appId}/html`, { version, html });

describe.each(["cookie", "bearer"] as AuthMode[])("HTML 앱 저장 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const editor = await login(t, "다니", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    await addMember(t, owner, spaceId, editor);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    return { t, owner, friend, editor, outsider, spaceId, otherSpace };
  }

  it("만들 때 비밀 블록을 떼어 내고, 비밀은 만든 사람·편집자에게만 보임", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    expect(app.config).toMatchObject({ source: "user", usesLocalStorage: false });

    const mine = await call(t, owner, "GET", `/v1/apps/${app.id}`);
    expect(mine.body.privateConfig).toEqual({
      answers: { q1: [SECRET_WORD, "제주"] },
      locked: { letter: { content: LETTER, openAt: "2027-05-01" } },
    });
    const src = await call(t, owner, "GET", `/v1/apps/${app.id}/html`);
    expect(src.status).toBe(200);
    expect(src.body.versionId).toBe(app.config.versionId);
    expect(src.body.html).toContain("v1");
    expect(src.body.html).not.toContain("ourkit-secrets");

    // 일반 멤버에게는 비밀이 어떤 응답에도 없음
    for (const path of [`/v1/apps/${app.id}`, `/v1/spaces/${spaceId}/apps`]) {
      const r = await call(t, friend, "GET", path);
      expect(r.status).toBe(200);
      const text = JSON.stringify(r.body);
      expect(text).not.toContain(SECRET_WORD);
      expect(text).not.toContain(LETTER);
    }
    expect((await call(t, friend, "GET", `/v1/apps/${app.id}`)).body.privateConfig).toBeNull();
    // 저장된 HTML 에도 비밀이 없음
    const [row] = await db.select().from(appHtmlVersions).where(eq(appHtmlVersions.appId, app.id));
    const { gunzipText } = await import("../src/lib/gzip");
    const stored = await gunzipText(row?.html ?? new Uint8Array());
    expect(stored).not.toContain(SECRET_WORD);
    expect(stored).not.toContain(LETTER);
  });

  it("HTML 보기·올리기·버전 목록·되돌리기는 만든 사람·편집자만, 다른 공간 사람은 404", async () => {
    const { t, owner, friend, editor, outsider, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    const vid = app.config.versionId;
    const paths = [
      ["GET", `/v1/apps/${app.id}/html`, undefined],
      ["PUT", `/v1/apps/${app.id}/html`, { version: app.version, html: page("x") }],
      ["GET", `/v1/apps/${app.id}/html/versions`, undefined],
      ["POST", `/v1/apps/${app.id}/html/versions/${vid}/restore`, { version: app.version }],
    ] as const;
    for (const [m, p, b] of paths) {
      expect((await call(t, friend, m, p, b)).status, `멤버 ${m} ${p}`).toBe(403);
      expect((await call(t, outsider, m, p, b)).status, `외부인 ${m} ${p}`).toBe(404);
    }
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${app.id}/editors/${editor.userId}`)).status,
    ).toBe(200);
    const r = await upload(t, editor, app.id, app.version, page("편집자가 고침"));
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.app.version).toBe(app.version + 1);
  });

  it("HTML 이 아닌 앱에는 HTML API 가 없고(404), 엔진과 html 값이 맞아야 만들 수 있음", async () => {
    const { t, owner, spaceId } = await setup();
    const qna = await newApp(t, owner, spaceId);
    expect((await call(t, owner, "GET", `/v1/apps/${qna}/html`)).status).toBe(404);
    expect((await upload(t, owner, qna, 1, page("x"))).status).toBe(404);
    const base = `/v1/spaces/${spaceId}/apps`;
    expect((await call(t, owner, "POST", base, { engine: "html", title: "x" })).status).toBe(400);
    expect(
      (await call(t, owner, "POST", base, { engine: "message", title: "x", html: page("x") }))
        .status,
    ).toBe(400);
    expect(
      (
        await call(t, owner, "POST", base, {
          engine: "html",
          title: "x",
          html: page("x"),
          privateConfig: { answers: {} },
        })
      ).status,
    ).toBe(400);
  });

  it("다시 올리면 덮어쓰고, 블록이 없으면 이전 비밀을 그대로 둠, 오래된 version 은 409", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    const kept = await upload(t, owner, app.id, app.version, page("v2"));
    expect(kept.status).toBe(200);
    expect(kept.body).toMatchObject({ secrets: "kept", answerCount: 1, lockedCount: 1 });
    expect(kept.body.app.privateConfig.answers.q1).toEqual([SECRET_WORD, "제주"]);

    const block = `<script type="application/ourkit-secrets">{"answers":{"a":"새정답","b":"x"}}</script>`;
    const replaced = await upload(t, owner, app.id, kept.body.app.version, page("v3", block));
    expect(replaced.body).toMatchObject({ secrets: "replaced", answerCount: 2, lockedCount: 0 });
    expect(JSON.stringify(replaced.body)).not.toContain(SECRET_WORD);

    expect((await upload(t, owner, app.id, app.version, page("늦은 저장"))).status).toBe(409);
    const src = await call(t, owner, "GET", `/v1/apps/${app.id}/html`);
    expect(src.body.html).toContain("v3");
  });

  it("localStorage 를 쓰는 HTML 은 표시해 둠", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(
      t,
      owner,
      spaceId,
      page("<script>localStorage.setItem('todo','[]')</script>"),
    );
    expect(app.config.usesLocalStorage).toBe(true);
    const r = await upload(t, owner, app.id, app.version, page("no storage"));
    expect(r.body).toMatchObject({ usesLocalStorage: false });
    expect(r.body.app.config.usesLocalStorage).toBe(false);
  });

  it("버전은 최근 4개만 남고, 이전 버전과 그때의 비밀로 되돌릴 수 있음", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    let version = app.version;
    for (const n of [2, 3, 4, 5, 6]) {
      const block = `<script type="application/ourkit-secrets">{"answers":{"q1":"정답${n}"}}</script>`;
      const r = await upload(t, owner, app.id, version, page(`v${n}`, block));
      expect(r.status).toBe(200);
      version = r.body.app.version;
    }
    const list = await call(t, owner, "GET", `/v1/apps/${app.id}/html/versions`);
    expect(list.body.versions).toHaveLength(HTML_VERSIONS_KEPT);
    expect(list.body.versions[0]).toMatchObject({ current: true, createdBy: { name: "민지" } });
    expect(list.body.versions.filter((v: { current: boolean }) => v.current)).toHaveLength(1);
    // 처음 버전은 지워져서 되돌릴 수 없음
    expect(
      (
        await call(
          t,
          owner,
          "POST",
          `/v1/apps/${app.id}/html/versions/${app.config.versionId}/restore`,
          { version },
        )
      ).status,
    ).toBe(404);

    const oldest = list.body.versions[HTML_VERSIONS_KEPT - 1];
    const back = await call(
      t,
      owner,
      "POST",
      `/v1/apps/${app.id}/html/versions/${oldest.id}/restore`,
      {
        version,
      },
    );
    expect(back.status, JSON.stringify(back.body)).toBe(200);
    expect(back.body.config.versionId).toBe(oldest.id);
    expect(back.body.privateConfig.answers).toEqual({ q1: ["정답3"] });
    expect((await call(t, owner, "GET", `/v1/apps/${app.id}/html`)).body.html).toContain("v3");

    // 되돌린 뒤 다시 올려도 되돌린 버전은 남음(지금 버전이었으므로)
    const again = await upload(t, owner, app.id, back.body.version, page("v7"));
    expect(again.status).toBe(200);
    const after = await call(t, owner, "GET", `/v1/apps/${app.id}/html/versions`);
    expect(after.body.versions).toHaveLength(HTML_VERSIONS_KEPT);
  });

  it("다른 앱·다른 공간의 버전으로는 되돌릴 수 없고, 설정 PATCH 로 versionId 를 바꿀 수 없음", async () => {
    const { t, owner, outsider, spaceId, otherSpace } = await setup();
    const mine = await newHtmlApp(t, owner, spaceId);
    const sibling = await newHtmlApp(t, owner, spaceId, page("같은 공간 다른 앱"));
    const foreign = await newHtmlApp(t, outsider, otherSpace, page("남의 앱"));
    for (const vid of [sibling.config.versionId, foreign.config.versionId, "not-a-uuid"]) {
      const r = await call(t, owner, "POST", `/v1/apps/${mine.id}/html/versions/${vid}/restore`, {
        version: mine.version,
      });
      expect(r.status, String(vid)).toBe(404);
    }
    const patched = await call(t, owner, "PATCH", `/v1/apps/${mine.id}`, {
      version: mine.version,
      config: {
        versionId: foreign.config.versionId,
        source: "template:x",
        usesLocalStorage: true,
        theme: { preset: "mint", accent: "blue", emoji: "🎁" },
      },
    });
    expect(patched.status, JSON.stringify(patched.body)).toBe(200);
    expect(patched.body.config).toMatchObject({
      versionId: mine.config.versionId,
      source: "user",
      usesLocalStorage: false,
      theme: { emoji: "🎁" },
    });
    const src = await call(t, owner, "GET", `/v1/apps/${mine.id}/html`);
    expect(src.body.html).toContain("v1");
  });

  it("비밀은 PATCH 로 고칠 수 있지만 형식을 검사함", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    const bad = await call(t, owner, "PATCH", `/v1/apps/${app.id}`, {
      version: app.version,
      privateConfig: { answers: { "띄어 쓴 키": "x" } },
    });
    expect(bad.status).toBe(400);
    const ok = await call(t, owner, "PATCH", `/v1/apps/${app.id}`, {
      version: app.version,
      privateConfig: { answers: { q1: "새 정답" } },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.privateConfig).toEqual({ answers: { q1: ["새 정답"] }, locked: {} });
  });

  it("1MB 를 넘는 HTML 과 망가진 비밀 블록은 거절", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    // 한글 한 글자는 3바이트: 글자 수는 한도 안이어도 바이트로는 넘음
    const big = page("가".repeat(400_000));
    expect((await upload(t, owner, app.id, app.version, big)).status).toBe(413);
    const broken = page("x", `<script type="application/ourkit-secrets">{"answers":`);
    const r = await upload(t, owner, app.id, app.version, broken);
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).not.toContain("answers");
  });

  it("공간의 HTML 총량을 넘으면 거절하고, 앱을 지우면 공간이 비워짐", async () => {
    const { t, owner, spaceId } = await setup();
    const filler = await newHtmlApp(t, owner, spaceId);
    const app = await newHtmlApp(t, owner, spaceId, page("작은 앱"));
    // 압축이 안 되는 큰 HTML 을 여러 번 올리는 대신, 총량 직전까지 찬 버전 하나를 직접 넣습니다.
    await db.insert(appHtmlVersions).values({
      appId: filler.id,
      spaceId,
      html: new Uint8Array(randomBytes(8)),
      size: 8,
      storedSize: SPACE_HTML_MAX_BYTES - 50,
      sha256: "x",
      createdBy: owner.userId,
    });
    const r = await upload(t, owner, app.id, app.version, page(randomBytes(3000).toString("hex")));
    expect(r.status).toBe(409);
    expect(r.body.error.code).toBe("quota_exceeded");

    expect((await call(t, owner, "DELETE", `/v1/apps/${filler.id}`)).status).toBe(200);
    const left = await db
      .select({ id: appHtmlVersions.id })
      .from(appHtmlVersions)
      .where(eq(appHtmlVersions.appId, filler.id));
    expect(left).toHaveLength(0);
    expect((await upload(t, owner, app.id, app.version, page("다시"))).status).toBe(200);
  });

  it("직접 올린 HTML 앱도 링크를 켤 수 있음(4-4), 멤버 전용 템플릿은 안 됨", async () => {
    const { t, owner, spaceId } = await setup();
    const app = await newHtmlApp(t, owner, spaceId);
    const r = await call(t, owner, "PUT", `/v1/apps/${app.id}/link`, { enabled: true });
    expect(r.status).toBe(200);
    expect((await call(t, owner, "GET", `/v1/apps/${app.id}/link`)).body.enabled).toBe(true);
    const manitto = await call(t, owner, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      templateId: "manitto",
      title: "마니또",
    });
    expect(manitto.status).toBe(201);
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${manitto.body.id}/link`, { enabled: true })).status,
    ).toBe(403);
  });

  it("기본 HTML 템플릿: 서버에 있는 코드로 만들고, 클라이언트가 보낸 코드는 받지 않음", async () => {
    const { t, owner, friend, spaceId } = await setup();
    const base = `/v1/spaces/${spaceId}/apps`;
    const theme = { preset: "mint", accent: "green", emoji: "🎁" };
    // 템플릿 id 와 함께 html 을 보내면 거부(가짜 코드를 템플릿처럼 보이게 하지 못하게)
    const forged = await call(t, owner, "POST", base, {
      engine: "html",
      templateId: "manitto",
      title: "마니또",
      config: { theme },
      html: page("가짜 코드"),
    });
    expect(forged.status).toBe(400);
    // 없는 템플릿·다른 엔진 템플릿은 거부
    for (const templateId of ["no-such", "couple-questions"]) {
      const r = await call(t, owner, "POST", base, { engine: "html", templateId, title: "x" });
      expect(r.status, templateId).toBe(400);
    }

    const r = await call(t, owner, "POST", base, {
      engine: "html",
      templateId: "manitto",
      title: "우리끼리 마니또",
      config: { theme },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.config).toMatchObject({
      source: "template:manitto",
      usesLocalStorage: false,
      theme,
    });
    const src = await call(t, owner, "GET", `/v1/apps/${r.body.id}/html`);
    expect(src.body.html).toBe(HTML_TEMPLATES.manitto);
    // 일반 멤버도 앱을 볼 수 있음(실행 화면은 run.test 에서 확인)
    expect((await call(t, friend, "GET", `/v1/apps/${r.body.id}`)).status).toBe(200);
  });

  it("GET /templates/:id 는 HTML 템플릿에만 코드를 붙이고, 목록에는 코드가 없음", async () => {
    const { t } = await setup();
    const list = await call(t, null, "GET", "/v1/templates");
    expect(JSON.stringify(list.body)).not.toContain("<!doctype");
    for (const tpl of TEMPLATES) {
      const r = await call(t, null, "GET", `/v1/templates/${tpl.id}`);
      expect(r.status).toBe(200);
      if (tpl.engine === "html") expect(r.body.html, tpl.id).toBe(HTML_TEMPLATES[tpl.id]);
      else expect(r.body.html, tpl.id).toBeUndefined();
    }
  });
});
