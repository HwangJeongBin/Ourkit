import { STORE_PENDING_MAX, TEMPLATES, storeTemplateId } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { storeItems } from "../src/db/schema";
import type { Shooter } from "../src/lib/shooter";
import { addMember, newSpace } from "./app-helpers";
import { type Agent, type TestApp, WEB, call, createTestApp, db, login } from "./helpers";

const SECRET = "몰래정답";
const page = (body: string) =>
  `<!doctype html><html><head><title>앱</title></head><body>${body}<script type="application/ourkit-secrets">{"answers":{"q1":["${SECRET}"]}}</script></body></html>`;

const meta = (over: Record<string, unknown> = {}) => ({
  name: "우리 밸런스 게임",
  description: "둘이 번갈아 고르는 밸런스 게임",
  emoji: "⚖️",
  category: "couple",
  nick: "만든이",
  agree: true,
  ...over,
});

async function htmlApp(t: TestApp, who: Agent, spaceId: string, body = "v1") {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "밸런스",
    html: page(body),
    config: { theme: { preset: "mint", accent: "blue", emoji: "🎈" } },
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; version: number };
}

function setup(opts: { admins?: string; shooter?: Shooter } = {}) {
  return createTestApp({
    env: { ADMIN_USER_IDS: opts.admins ?? "*" },
    deps: opts.shooter ? { shooter: opts.shooter } : {},
  });
}

async function people(t: TestApp) {
  const maker = await login(t, "민지");
  const friend = await login(t, "하니");
  const spaceId = await newSpace(t, maker);
  await addMember(t, maker, spaceId, friend);
  return { maker, friend, spaceId };
}

const templates = async (t: TestApp) =>
  (await call(t, null, "GET", "/v1/templates")).body.templates as {
    id: string;
    creatorNick?: string;
    uses?: number;
    thumb?: string;
  }[];

describe("스토어 2단계: 사용자 앱 올리기", () => {
  it("신청 → 검수 대기(스토어에 안 보임) → 승인하면 보이고 가져올 수 있음, 비밀은 가지 않음", async () => {
    const t = setup();
    const { maker, friend, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);

    const cand = await call(t, maker, "GET", "/v1/me/store-candidates");
    expect(cand.body.items).toHaveLength(1);
    expect(cand.body.items[0]).toMatchObject({ appId: app.id, hasSecrets: true, item: null });
    expect(cand.body.defaultNick).toBe("민지");
    // 멤버라도 만든 사람이 아니면 후보가 아니고 신청도 못 함
    expect((await call(t, friend, "GET", "/v1/me/store-candidates")).body.items).toHaveLength(0);
    const no = await call(t, friend, "POST", `/v1/apps/${app.id}/store`, meta());
    expect(no.status).toBe(403);

    const sub = await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta());
    expect(sub.status, JSON.stringify(sub.body)).toBe(201);
    const id = sub.body.id as string;
    expect(sub.body.status).toBe("pending");
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(false);
    expect((await call(t, null, "GET", `/v1/templates/u-${id}`)).status).toBe(404);

    // 검수함
    const list = await call(t, maker, "GET", "/v1/admin/store");
    expect(list.body.items.map((x: { id: string }) => x.id)).toContain(id);
    const detail = await call(t, maker, "GET", `/v1/admin/store/${id}`);
    expect(detail.body.html).toContain("v1");
    expect(detail.body.html).not.toContain(SECRET);
    expect((await call(t, maker, "POST", `/v1/admin/store/${id}/approve`)).status).toBe(200);

    const listed = (await templates(t)).find((x) => x.id === storeTemplateId(id));
    expect(listed).toMatchObject({ creatorNick: "만든이", uses: 0 });
    expect(listed?.thumb).toBeUndefined();
    const tpl = await call(t, null, "GET", `/v1/templates/u-${id}`);
    expect(tpl.body).toMatchObject({ name: "우리 밸런스 게임", engine: "html" });
    expect(tpl.body.theme).toEqual({ preset: "mint", accent: "blue", emoji: "⚖️" });
    expect(tpl.body.html).not.toContain(SECRET);

    // 다른 사람이 자기 공간으로 가져오기
    const other = await login(t, "다니");
    const otherSpace = await newSpace(t, other, "다니 공간");
    const made = await call(t, other, "POST", `/v1/spaces/${otherSpace}/apps`, {
      engine: "html",
      title: "가져온 밸런스",
      templateId: storeTemplateId(id),
      config: {},
    });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.config).toMatchObject({ source: "user" });
    expect(made.body.config.theme.emoji).toBe("⚖️");
    const src = await call(t, other, "GET", `/v1/apps/${made.body.id}/html`);
    expect(src.body.html).toContain("v1");
    // 가져온 앱은 남이 만든 것이라 다시 올릴 수 없음
    expect((await call(t, other, "GET", "/v1/me/store-candidates")).body.items).toHaveLength(0);
    const again = await call(t, other, "POST", `/v1/apps/${made.body.id}/store`, meta());
    expect(again.status).toBe(403);
    expect((await templates(t)).find((x) => x.id === storeTemplateId(id))?.uses).toBe(1);

    // 결과 알림은 한 번
    const res = await call(t, maker, "GET", "/v1/me/store/results");
    expect(res.body.items).toEqual([
      { id, name: "우리 밸런스 게임", emoji: "⚖️", outcome: "approved", reason: null },
    ]);
    await call(t, maker, "POST", `/v1/me/store/results/${id}/seen`, {});
    expect((await call(t, maker, "GET", "/v1/me/store/results")).body.items).toHaveLength(0);
  });

  it("새 버전은 승인될 때까지 예전 버전이 보이고, 반려하면 예전 버전 그대로", async () => {
    const t = setup();
    const { maker, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);
    const id = (await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta())).body.id;
    await call(t, maker, "POST", `/v1/admin/store/${id}/approve`);

    const up = await call(t, maker, "PUT", `/v1/apps/${app.id}/html`, {
      version: app.version,
      html: page("v2"),
    });
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    const again = await call(
      t,
      maker,
      "POST",
      `/v1/apps/${app.id}/store`,
      meta({ name: "새 이름" }),
    );
    expect(again.status).toBe(200);
    expect(again.body.status).toBe("approved");

    let tpl = await call(t, null, "GET", `/v1/templates/u-${id}`);
    expect(tpl.body.html).toContain("v1");
    expect(tpl.body.name).toBe("우리 밸런스 게임");

    const rej = await call(t, maker, "POST", `/v1/admin/store/${id}/reject`, {
      reason: "버튼이 안 눌려요",
    });
    expect(rej.status).toBe(200);
    tpl = await call(t, null, "GET", `/v1/templates/u-${id}`);
    expect(tpl.body.html).toContain("v1");
    const mine = await call(t, maker, "GET", "/v1/me/store");
    expect(mine.body.items[0]).toMatchObject({
      status: "approved",
      pending: false,
      rejectReason: "버튼이 안 눌려요",
    });

    await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta({ name: "새 이름" }));
    await call(t, maker, "POST", `/v1/admin/store/${id}/approve`);
    tpl = await call(t, null, "GET", `/v1/templates/u-${id}`);
    expect(tpl.body.html).toContain("v2");
    expect(tpl.body.name).toBe("새 이름");
  });

  it("첫 신청을 반려하면 스토어에 없고, 고쳐서 같은 항목으로 다시 신청", async () => {
    const t = setup();
    const { maker, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);
    const id = (await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta())).body.id;
    await call(t, maker, "POST", `/v1/admin/store/${id}/reject`, { reason: "설명이 달라요" });
    expect((await call(t, maker, "GET", "/v1/me/store/results")).body.items[0]).toMatchObject({
      outcome: "rejected",
      reason: "설명이 달라요",
    });
    const re = await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta());
    expect(re.body).toEqual({ id, status: "pending" });
    // 다시 신청하면 예전 결과 알림은 사라짐
    expect((await call(t, maker, "GET", "/v1/me/store/results")).body.items).toHaveLength(0);
  });

  it("기본 템플릿 앱·남의 앱은 올릴 수 없고, 검수 중 한도를 넘으면 429", async () => {
    const t = setup();
    const { maker, spaceId } = await people(t);
    const tplApp = await call(t, maker, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "기본",
      templateId: TEMPLATES.find((x) => x.engine === "html")?.id,
      config: {},
    });
    expect(tplApp.status).toBe(201);
    const r = await call(t, maker, "POST", `/v1/apps/${tplApp.body.id}/store`, meta());
    expect(r.status).toBe(400);
    for (let i = 0; i < STORE_PENDING_MAX; i++) {
      const a = await htmlApp(t, maker, spaceId, `앱${i}`);
      expect((await call(t, maker, "POST", `/v1/apps/${a.id}/store`, meta())).status).toBe(201);
    }
    const extra = await htmlApp(t, maker, spaceId, "넘침");
    const over = await call(t, maker, "POST", `/v1/apps/${extra.id}/store`, meta());
    expect(over.status).toBe(429);
    expect(over.body.error.code).toBe("store_pending_max");
  });

  it("로그인한 서로 다른 3명이 신고하면 숨김, 익명·같은 사람은 세지 않음, 운영자가 다시 보이게", async () => {
    const t = setup();
    const { maker, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);
    const id = (await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta())).body.id;
    await call(t, maker, "POST", `/v1/admin/store/${id}/approve`);
    const report = { reason: "abuse", detail: "" };

    const a = await login(t, "가");
    const b = await login(t, "나");
    const c = await login(t, "다");
    const anon = await call(t, null, "POST", `/v1/store/${id}/report`, report, { origin: WEB });
    expect(anon.status).toBe(200);
    t.clock.advanceMs(61_000); // 같은 IP 신고 빈도 제한(3/분)
    await call(t, a, "POST", `/v1/store/${id}/report`, report);
    t.clock.advanceMs(61_000); // 같은 IP 신고 빈도 제한(3/분)
    await call(t, a, "POST", `/v1/store/${id}/report`, report);
    t.clock.advanceMs(61_000); // 같은 IP 신고 빈도 제한(3/분)
    await call(t, b, "POST", `/v1/store/${id}/report`, report);
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(true);
    t.clock.advanceMs(61_000); // 같은 IP 신고 빈도 제한(3/분)
    await call(t, c, "POST", `/v1/store/${id}/report`, report);
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(false);
    // 숨긴 동안에는 새 버전 신청 불가
    const sub = await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta());
    expect(sub.status).toBe(409);

    const hidden = await call(t, maker, "GET", "/v1/admin/store?filter=hidden");
    expect(hidden.body.items[0]).toMatchObject({ id, reports: 4 });
    await call(t, maker, "POST", `/v1/admin/store/${id}/restore`);
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(true);
    // 확인한 뒤로는 다시 0부터
    t.clock.advanceMs(61_000); // 같은 IP 신고 빈도 제한(3/분)
    await call(t, a, "POST", `/v1/store/${id}/report`, report);
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(true);
  });

  it("운영자가 아니면 검수함은 404, 운영자 목록에 있는 사람만", async () => {
    const t0 = setup({ admins: "" });
    const u = await login(t0, "보통");
    expect((await call(t0, u, "GET", "/v1/admin/me")).status).toBe(404);
    expect((await call(t0, u, "GET", "/v1/admin/store")).status).toBe(404);

    const t1 = setup({ admins: "00000000-0000-4000-8000-000000000000" });
    const v = await login(t1, "보통2");
    expect((await call(t1, v, "GET", "/v1/admin/me")).status).toBe(404);
    const t2 = setup({ admins: v.userId });
    const v2 = await login(t2, "보통2");
    expect(v2.userId).toBe(v.userId);
    expect((await call(t2, v2, "GET", "/v1/admin/me")).status).toBe(200);
  });

  it("승인하면 첫 화면을 찍어 썸네일로 내고, 내리면 스토어와 썸네일에서 빠짐", async () => {
    const shots: string[] = [];
    const t = setup({
      shooter: {
        async shoot(url) {
          shots.push(url);
          return new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
        },
      },
    });
    const { maker, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);
    const id = (await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta())).body.id;
    await call(t, maker, "POST", `/v1/admin/store/${id}/approve`);
    await t.settle();
    expect(shots).toEqual([`${t.config.webOrigin}/shot/u-${id}`]);
    const thumb = (await templates(t)).find((x) => x.id === storeTemplateId(id))?.thumb;
    expect(thumb).toBe(`${t.config.apiOrigin}/v1/store/${id}/thumb?v=1`);
    const img = await t.app.request(`/v1/store/${id}/thumb?v=1`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");

    expect((await call(t, maker, "DELETE", `/v1/me/store/${id}`)).status).toBe(200);
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(false);
    expect((await t.app.request(`/v1/store/${id}/thumb?v=1`)).status).toBe(404);
    // 내린 앱은 가져올 수 없음
    const made = await call(t, maker, "POST", `/v1/spaces/${spaceId}/apps`, {
      engine: "html",
      title: "x",
      templateId: storeTemplateId(id),
      config: {},
    });
    expect(made.status).toBe(404);
    expect(made.body.error.code).toBe("store_gone");
  });

  it("탈퇴하면 올린 앱을 내리고 별명을 지움", async () => {
    const t = setup();
    const { maker, spaceId } = await people(t);
    const app = await htmlApp(t, maker, spaceId);
    const id = (await call(t, maker, "POST", `/v1/apps/${app.id}/store`, meta())).body.id;
    await call(t, maker, "POST", `/v1/admin/store/${id}/approve`);
    const del = await call(t, maker, "DELETE", "/v1/me", { confirm: true });
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    const [row] = await db.select().from(storeItems).where(eq(storeItems.id, id));
    expect(row?.status).toBe("removed");
    expect(row?.nick).not.toBe("만든이");
    expect((await templates(t)).some((x) => x.id === storeTemplateId(id))).toBe(false);
  });
});
