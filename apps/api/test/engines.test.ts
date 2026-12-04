import { APP_SEED_MAX, TEMPLATES } from "@ourkit/schema";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { newApp, newSpace } from "./app-helpers";
import { call, createTestApp, db, login } from "./helpers";

const col = (appId: string, name: string) => `/v1/apps/${appId}/data/collections/${name}`;

async function recordCount(appId?: string) {
  const rows = await db.execute<{ n: number }>(
    appId
      ? sql`SELECT count(*)::int AS n FROM app_records WHERE app_id = ${appId}`
      : sql`SELECT count(*)::int AS n FROM app_records`,
  );
  return Number(rows[0]?.n ?? 0);
}

describe("4단계 엔진: 템플릿·설정·처음 기록", () => {
  it("템플릿 6개를 그대로(설정·정답·처음 기록 포함) 앱으로 만들 수 있음", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    for (const tpl of TEMPLATES) {
      const r = await call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, {
        engine: tpl.engine,
        templateId: tpl.id,
        title: tpl.title,
        config: tpl.config,
        ...(tpl.privateConfig && { privateConfig: tpl.privateConfig }),
        ...(tpl.seed && { seed: tpl.seed }),
      });
      expect(r.status, `${tpl.id}: ${JSON.stringify(r.body)}`).toBe(201);
    }
  });

  it("체크리스트 처음 항목: 만든 사람이 쓴 기록으로, 넣은 순서대로, 체크 안 된 상태", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const texts = ["우유", "계란", "두부", "파", "김"];
    const appId = await newApp(t, u, spaceId, "checklist", {
      seed: { items: texts.map((text) => ({ text })) },
    });
    const list = await call(t, u, "GET", col(appId, "items"));
    expect(list.status).toBe(200);
    expect(list.body.records.map((r: { data: { text: string } }) => r.data.text)).toEqual(texts);
    expect(list.body.records[0]).toMatchObject({
      mine: true,
      author: { kind: "member", userId: u.userId },
      data: { done: false, checkedBy: null, checkedAt: null },
    });
  });

  it("처음 기록이 잘못되면 400 이고 앱도 기록도 만들어지지 않음", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const before = await recordCount();
    const bad = [
      { engine: "checklist", seed: { nope: [{ text: "x" }] } },
      { engine: "checklist", seed: { items: [{ text: "x", done: true }] } },
      { engine: "checklist", seed: { items: [{ text: "" }] } },
      {
        engine: "checklist",
        seed: { items: Array.from({ length: APP_SEED_MAX + 1 }, (_, i) => ({ text: `${i}` })) },
      },
      // 퀴즈 제출(1인 1회)은 처음 기록으로 넣을 수 없음
      {
        engine: "quiz",
        config: { questions: [{ text: "문제", choices: ["a", "b"] }] },
        privateConfig: { answers: [0] },
        seed: { submissions: [{ choices: [0] }] },
      },
    ];
    for (const b of bad) {
      const r = await call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, { title: "x", ...b });
      expect(r.status, JSON.stringify(b)).toBe(400);
    }
    const apps = await call(t, u, "GET", `/v1/spaces/${spaceId}/apps`);
    expect(apps.body.apps).toHaveLength(0);
    expect(await recordCount()).toBe(before);
  });

  it("남의 공간에는 처음 기록과 함께 앱을 만들 수 없음(404, 기록 없음)", async () => {
    const t = createTestApp();
    const owner = await login(t, "민지");
    const stranger = await login(t, "낯선이");
    const spaceId = await newSpace(t, owner);
    const before = await recordCount();
    const r = await call(t, stranger, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "checklist",
      title: "몰래",
      seed: { items: [{ text: "몰래 넣은 항목" }] },
    });
    expect(r.status).toBe(404);
    expect(await recordCount()).toBe(before);
  });

  it("엔진 설정은 엄격하게 검사(모르는 필드, 선택지 1개, 없는 카드 색)", async () => {
    const t = createTestApp();
    const u = await login(t, "민지");
    const spaceId = await newSpace(t, u);
    const create = (body: Record<string, unknown>) =>
      call(t, u, "POST", `/v1/spaces/${spaceId}/apps`, { title: "x", ...body });
    expect((await create({ engine: "checklist", config: { foo: 1 } })).status).toBe(400);
    expect((await create({ engine: "message", config: { intro: "a".repeat(301) } })).status).toBe(
      400,
    );
    expect(
      (
        await create({
          engine: "quiz",
          config: { questions: [{ text: "문제", choices: ["하나뿐"] }] },
          privateConfig: { answers: [0] },
        })
      ).status,
    ).toBe(400);

    const appId = await newApp(t, u, spaceId, "message");
    const ok = await call(t, u, "POST", col(appId, "messages"), { text: "축하해", style: "pink" });
    expect(ok.status).toBe(201);
    const badStyle = await call(t, u, "POST", col(appId, "messages"), {
      text: "축하해",
      style: "<script>",
    });
    expect(badStyle.status).toBe(400);
    const patch = await call(t, u, "PATCH", `${col(appId, "messages")}/${ok.body.id}`, {
      style: "blue",
    });
    expect(patch.body.data).toMatchObject({ text: "축하해", style: "blue" });
  });
});
