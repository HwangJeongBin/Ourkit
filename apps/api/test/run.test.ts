import { HTML_VERSIONS_KEPT, RUN_TICKET_TTL_MS } from "@ourkit/schema";
import { HTML_TEMPLATES } from "@ourkit/schema/html-templates";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { appLinks } from "../src/db/schema";
import { signRunTicket, verifyRunTicket } from "../src/lib/run-ticket";
import { blockLink } from "../src/services/reports";
import { type Guest, addMember, gcall, joinLink, newApp, newSpace, openLink } from "./app-helpers";
import {
  type Agent,
  type AuthMode,
  type TestApp,
  WEB,
  call,
  createTestApp,
  db,
  login,
} from "./helpers";

const secretsBlock = `<script type="application/ourkit-secrets">{"answers":{"q1":"숨은정답"}}</script>`;
const page = (body: string) =>
  `<!doctype html><html><head><title>앱</title></head><body>${body}${secretsBlock}</body></html>`;

async function newHtmlApp(t: TestApp, who: Agent, spaceId: string, body = "첫판") {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    title: "우리 게임",
    html: page(body),
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; version: number; config: { versionId: string } };
}

const issue = (t: TestApp, who: Agent | null, appId: string) =>
  call(t, who, "POST", `/v1/apps/${appId}/run`, {}, who ? {} : { origin: WEB });
/** 실행 표로 읽기는 로그인 없이(iframe 은 쿠키가 없음) */
const open = (t: TestApp, ticket: string) => call(t, null, "GET", `/v1/run/${ticket}`);

describe.each(["cookie", "bearer"] as AuthMode[])("HTML 앱 실행 표 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const friend = await login(t, "하니", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    await addMember(t, owner, spaceId, friend);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const app = await newHtmlApp(t, owner, spaceId);
    return { t, owner, friend, outsider, spaceId, otherSpace, app };
  }

  it("멤버는 표를 받아 로그인 없이 HTML 을 읽음(비밀 블록은 없음)", async () => {
    const { t, friend, app } = await setup();
    const r = await issue(t, friend, app.id);
    expect(r.status).toBe(200);
    expect(Date.parse(r.body.expiresAt) - Date.parse("2026-12-03T00:00:00Z")).toBeLessThanOrEqual(
      RUN_TICKET_TTL_MS + 60_000,
    );
    const h = await open(t, r.body.ticket);
    expect(h.status).toBe(200);
    expect(h.res.headers.get("cache-control")).toBe("private, no-store");
    expect(h.body.title).toBe("우리 게임");
    expect(h.body.html).toContain("첫판");
    expect(h.body.html).not.toContain("숨은정답");
    expect(h.body.html).not.toContain("ourkit-secrets");
  });

  it("공간 밖 사람·로그인 안 한 사람·html 이 아닌 앱은 표를 못 받음", async () => {
    const { t, owner, outsider, spaceId, app } = await setup();
    expect((await issue(t, outsider, app.id)).status).toBe(404);
    expect((await issue(t, null, app.id)).status).toBe(401);
    const qna = await newApp(t, owner, spaceId, "qna");
    expect((await issue(t, owner, qna)).status).toBe(404);
  });

  it("위조·변조·다른 키·모양이 틀린 표는 404", async () => {
    const { t, owner, outsider, otherSpace, app } = await setup();
    const { ticket } = (await issue(t, owner, app.id)).body as { ticket: string };
    const [body = "", mac = ""] = ticket.split(".");

    // 내용을 다른 앱으로 바꾸고 서명은 그대로
    const other = await newHtmlApp(t, outsider, otherSpace, "남의 앱");
    const forged = Buffer.from(
      Buffer.from(body, "base64url").toString().replace(app.id, other.id),
    ).toString("base64url");
    expect((await open(t, `${forged}.${mac}`)).status).toBe(404);
    // 서명 한 글자 바꾸기
    const flipped = mac.slice(0, -1) + (mac.endsWith("A") ? "B" : "A");
    expect((await open(t, `${body}.${flipped}`)).status).toBe(404);
    // 다른 키로 서명한 표
    const claims = verifyRunTicket(t.config.runTicketSecret, ticket, new Date(0));
    expect(claims).not.toBeNull();
    if (!claims) return;
    const wrongKey = signRunTicket("다른-비밀-키-다른-비밀-키-다른-비밀-키", claims);
    expect((await open(t, wrongKey)).status).toBe(404);
    for (const bad of ["x", `${body}`, `${body}.`, "../apps", `${body}.${mac}.x`]) {
      expect((await open(t, encodeURIComponent(bad))).status, bad).toBe(404);
    }
  });

  it("남의 공간 앱을 가리키도록 올바른 키로 서명해도, 그 공간 멤버가 아니면 404", async () => {
    const { t, owner, outsider, otherSpace } = await setup();
    const other = await newHtmlApp(t, outsider, otherSpace, "남의 앱");
    const ticket = signRunTicket(t.config.runTicketSecret, {
      appId: other.id,
      spaceId: otherSpace,
      versionId: other.config.versionId,
      viewer: { kind: "member", userId: owner.userId },
      exp: Date.now() + 60_000 * 60 * 24 * 365 * 10,
    });
    expect((await open(t, ticket)).status).toBe(404);
  });

  it("10분이 지나면 만료, 그 전에는 여러 번 열 수 있음(새로고침)", async () => {
    const { t, friend, app } = await setup();
    const { ticket } = (await issue(t, friend, app.id)).body as { ticket: string };
    expect((await open(t, ticket)).status).toBe(200);
    expect((await open(t, ticket)).status).toBe(200);
    t.clock.advanceMs(RUN_TICKET_TTL_MS + 1);
    expect((await open(t, ticket)).status).toBe(404);
  });

  it("표를 받은 뒤 공간을 나가거나 앱이 지워지면 열리지 않음", async () => {
    const { t, owner, friend, spaceId, app } = await setup();
    const a = (await issue(t, friend, app.id)).body.ticket as string;
    const b = (await issue(t, owner, app.id)).body.ticket as string;
    expect((await call(t, friend, "POST", `/v1/spaces/${spaceId}/leave`, {})).status).toBe(200);
    expect((await open(t, a)).status).toBe(404);
    expect((await open(t, b)).status).toBe(200);
    expect((await call(t, owner, "DELETE", `/v1/apps/${app.id}`)).status).toBe(200);
    expect((await open(t, b)).status).toBe(404);
  });

  it("표는 받은 때의 버전을 열고, 그 버전이 정리되면 404", async () => {
    const { t, owner, app } = await setup();
    const old = (await issue(t, owner, app.id)).body.ticket as string;
    let version = app.version;
    for (let i = 1; i <= HTML_VERSIONS_KEPT; i++) {
      const r = await call(t, owner, "PUT", `/v1/apps/${app.id}/html`, {
        version,
        html: page(`새판${i}`),
      });
      expect(r.status).toBe(200);
      version = r.body.app.version;
      if (i === 1) expect((await open(t, old)).body.html).toContain("첫판");
    }
    expect((await open(t, old)).status).toBe(404);
    const fresh = (await issue(t, owner, app.id)).body.ticket as string;
    expect((await open(t, fresh)).body.html).toContain(`새판${HTML_VERSIONS_KEPT}`);
  });
});

async function newTemplateApp(t: TestApp, who: Agent, spaceId: string, templateId = "family-trip") {
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, {
    engine: "html",
    templateId,
    title: "우리 여행",
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body as { id: string; version: number; config: { versionId: string } };
}

/** 링크 참여자가 실행 표 받기(쿠키는 이 링크 경로에만 쓰임) */
const issueLink = (t: TestApp, g: Guest | Record<string, string>, token: string) =>
  gcall(t, g, "POST", `/v1/l/${token}/run`, {});

describe.each(["cookie", "bearer"] as AuthMode[])("링크 참여자 실행 표 (%s)", (mode) => {
  async function setup() {
    const t = createTestApp();
    const owner = await login(t, "민지", mode);
    const outsider = await login(t, "해린", mode);
    const spaceId = await newSpace(t, owner);
    const otherSpace = await newSpace(t, outsider, "남의 공간");
    const app = await newTemplateApp(t, owner, spaceId);
    const token = await openLink(t, owner, app.id);
    const guest = await joinLink(t, mode, token, "손님");
    return { t, owner, outsider, spaceId, otherSpace, app, token, guest };
  }

  it("기본 템플릿 앱은 참여자가 표를 받아 지금 버전을 열고, local 은 자기 것만", async () => {
    const { t, owner, app, token, guest } = await setup();
    await call(t, owner, "PUT", `/v1/apps/${app.id}/data/local`, { items: { who: "민지" } });
    const put = await gcall(t, guest, "PUT", `/v1/l/${token}/data/local`, {
      items: { who: "손님" },
    });
    expect(put.status).toBe(200);
    const r = await issueLink(t, guest, token);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const h = await open(t, r.body.ticket);
    expect(h.status).toBe(200);
    expect(h.body.title).toBe("우리 여행");
    expect(h.body.html).toBe(HTML_TEMPLATES["family-trip"]);
    expect(h.body.local).toEqual({ who: "손님" });
    // 멤버 표는 멤버 자기 것
    const m = await open(t, (await issue(t, owner, app.id)).body.ticket);
    expect(m.body.local).toEqual({ who: "민지" });
  });

  it("링크 미리보기(OG)는 템플릿 소개 문구와 이모지", async () => {
    const { t, token } = await setup();
    const r = await call(t, null, "GET", `/v1/public/l/${token}/preview`);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      title: "우리 여행",
      description: "날짜별 일정을 가족이 함께 채우고 D-day를 세요.",
      emoji: "🗺️",
      engine: "html",
    });
  });

  it("참여 전·없는 토큰은 표를 못 받음", async () => {
    const { t, token } = await setup();
    const first: Record<string, string> =
      mode === "cookie" ? { origin: WEB } : { "x-ourkit-participant": "new" };
    expect((await issueLink(t, first, token)).status).toBe(401);
    expect((await issueLink(t, first, "A".repeat(22))).status).toBe(404);
  });

  it("직접 올린 HTML 앱은 링크로 열 수 없고, 템플릿을 고쳐 올리면 링크와 표가 함께 꺼짐", async () => {
    const { t, owner, spaceId, app, token, guest } = await setup();
    const user = await newHtmlApp(t, owner, spaceId);
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${user.id}/link`, { enabled: true })).status,
    ).toBe(403);

    const ticket = (await issueLink(t, guest, token)).body.ticket as string;
    const up = await call(t, owner, "PUT", `/v1/apps/${app.id}/html`, {
      version: app.version,
      html: page("고친 판"),
    });
    expect(up.status).toBe(200);
    expect((await open(t, ticket)).status).toBe(404);
    expect((await issueLink(t, guest, token)).status).toBe(404);
    // 직접 켜려 해도 거부
    expect((await call(t, owner, "PUT", `/v1/apps/${app.id}/link`, { enabled: true })).status).toBe(
      403,
    );
  });

  it("링크를 끄거나 재발급하거나 신고로 닫히면 이미 받은 표도 못 씀", async () => {
    const { t, owner, app, token, guest } = await setup();
    const a = (await issueLink(t, guest, token)).body.ticket as string;
    expect(
      (await call(t, owner, "PUT", `/v1/apps/${app.id}/link`, { enabled: false })).status,
    ).toBe(200);
    expect((await open(t, a)).status).toBe(404);
    expect((await issueLink(t, guest, token)).status).toBe(404);

    await call(t, owner, "PUT", `/v1/apps/${app.id}/link`, { enabled: true });
    const b = (await issueLink(t, guest, token)).body.ticket as string;
    expect((await open(t, b)).status).toBe(200);
    const rotated = await call(t, owner, "POST", `/v1/apps/${app.id}/link/rotate`, {});
    expect(rotated.status).toBe(200);
    expect((await open(t, b)).status).toBe(404);
    expect((await issueLink(t, guest, token)).status).toBe(404);
    expect((await issueLink(t, guest, rotated.body.token)).status).toBe(401);

    // 신고로 닫히면(4-1) 받아 둔 참여자 표도 열리지 않음
    const again = await joinLink(t, mode, rotated.body.token, "손님2");
    const c = (await issueLink(t, again, rotated.body.token)).body.ticket as string;
    expect((await open(t, c)).status).toBe(200);
    await blockLink(db, app.id, t.clock.now());
    const blocked = await open(t, c);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe("link_blocked");
  });

  it("참여자 id 를 다른 앱·멤버 데이터로 돌려쓰도록 올바른 키로 서명해도 404", async () => {
    const { t, owner, outsider, otherSpace, spaceId, app, token, guest } = await setup();
    const claims = verifyRunTicket(
      t.config.runTicketSecret,
      (await issueLink(t, guest, token)).body.ticket,
      new Date(0),
    );
    expect(claims?.viewer.kind).toBe("participant");
    if (!claims || claims.viewer.kind !== "participant") return;
    const exp = Date.now() + 60_000 * 60 * 24 * 365 * 10;
    const sign = (c: Partial<typeof claims>) =>
      signRunTicket(t.config.runTicketSecret, { ...claims, exp, ...c });
    expect((await open(t, sign({}))).status).toBe(200);

    // 남의 공간 템플릿 앱(링크도 켜짐)
    const other = await newTemplateApp(t, outsider, otherSpace);
    await openLink(t, outsider, other.id);
    expect(
      (
        await open(
          t,
          sign({ appId: other.id, spaceId: otherSpace, versionId: other.config.versionId }),
        )
      ).status,
    ).toBe(404);
    // 같은 공간의 다른 템플릿 앱(링크 꺼짐·켜짐 모두)
    const sibling = await newTemplateApp(t, owner, spaceId, "time-capsule");
    const sib = { appId: sibling.id, versionId: sibling.config.versionId };
    expect((await open(t, sign(sib))).status).toBe(404);
    await openLink(t, owner, sibling.id);
    expect((await open(t, sign(sib))).status).toBe(404);
    // 같은 앱의 다른 버전 id, 다른 공간 id
    expect((await open(t, sign({ versionId: sibling.config.versionId }))).status).toBe(404);
    expect((await open(t, sign({ spaceId: otherSpace }))).status).toBe(404);
    // 참여자 id 를 멤버 userId 처럼 쓰거나, 멤버 userId 를 참여자처럼 쓰기
    expect(
      (await open(t, sign({ viewer: { kind: "member", userId: claims.viewer.participantId } })))
        .status,
    ).toBe(404);
    expect(
      (await open(t, sign({ viewer: { kind: "participant", participantId: owner.userId } })))
        .status,
    ).toBe(404);
    expect(app.id).toBe(claims.appId);
  });

  it("멤버끼리만 쓰는 템플릿(마니또)은 링크를 켤 수 없고, 켜져 있어도 표를 주지 않음", async () => {
    const { t, owner, spaceId } = await setup();
    const manitto = await newTemplateApp(t, owner, spaceId, "manitto");
    const put = await call(t, owner, "PUT", `/v1/apps/${manitto.id}/link`, { enabled: true });
    expect(put.status).toBe(403);
    // 링크 행이 켜진 채 남아 있어도(규칙이 바뀌기 전 등) 실행은 막힘
    await call(t, owner, "PUT", `/v1/apps/${manitto.id}/link`, { visibility: "public" });
    await db.update(appLinks).set({ enabled: true }).where(eq(appLinks.appId, manitto.id));
    const token = (await call(t, owner, "GET", `/v1/apps/${manitto.id}/link`)).body.token as string;
    const g = await joinLink(t, mode, token, "손님");
    expect((await issueLink(t, g, token)).status).toBe(404);
  });

  it("10분이 지나면 만료", async () => {
    const { t, token, guest } = await setup();
    const ticket = (await issueLink(t, guest, token)).body.ticket as string;
    t.clock.advanceMs(RUN_TICKET_TTL_MS + 1);
    expect((await open(t, ticket)).status).toBe(404);
  });

  it("앱이 지워지면 404", async () => {
    const { t, owner, app, token, guest } = await setup();
    const ticket = (await issueLink(t, guest, token)).body.ticket as string;
    expect((await call(t, owner, "DELETE", `/v1/apps/${app.id}`)).status).toBe(200);
    expect((await open(t, ticket)).status).toBe(404);
  });
});

describe("실행 표 서명 키", () => {
  it("운영에서는 32자 이상 키가 필요", async () => {
    const { loadConfig } = await import("../src/config");
    const base = {
      NODE_ENV: "production",
      DATABASE_URL: "postgres://x",
      API_ORIGIN: "https://api.example.com",
      WEB_ORIGIN: "https://example.com",
    };
    expect(() => loadConfig(base)).toThrow(/RUN_TICKET_SECRET/);
    expect(() => loadConfig({ ...base, RUN_TICKET_SECRET: "짧음" })).toThrow(/RUN_TICKET_SECRET/);
    expect(loadConfig({ ...base, RUN_TICKET_SECRET: "k".repeat(32) }).runTicketSecret).toBe(
      "k".repeat(32),
    );
  });
});
