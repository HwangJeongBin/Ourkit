import { HTML_VERSIONS_KEPT, RUN_TICKET_TTL_MS } from "@ourkit/schema";
import { describe, expect, it } from "vitest";
import { signRunTicket, verifyRunTicket } from "../src/lib/run-ticket";
import { addMember, newApp, newSpace } from "./app-helpers";
import {
  type Agent,
  type AuthMode,
  type TestApp,
  WEB,
  call,
  createTestApp,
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
