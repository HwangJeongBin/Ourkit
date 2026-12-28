import { readFileSync } from "node:fs";
import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { type FrameLocator, type Page, expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, turnOnLink } from "./helpers";

/**
 * 직접 만든 앱이 실행 칸(iframe) 자신을 외부 주소로 옮겨 입력 내용을 내보내지 못하는지(본 화면 CSP frame-src).
 * 외부 서버를 실제로 띄워 받은 요청을 셉니다. 앱은 휴대폰 확인용과 같은 파일(docs/frame-exit-check.md)이고 주소만 바꿉니다.
 */
const TITLE = "밖으로 나가기 확인";
const WAYS = ["href", "replace", "link", "meta"] as const;

let outside: Server;
let outsideUrl = "";
let hits: string[] = [];

test.beforeAll(async () => {
  outside = createServer((req, res) => {
    hits.push(req.url ?? "");
    res.setHeader("content-type", "text/html");
    res.end("<h1>outside</h1>");
  });
  await new Promise<void>((done) => outside.listen(0, "127.0.0.1", done));
  outsideUrl = `http://127.0.0.1:${(outside.address() as AddressInfo).port}/`;
});
test.afterAll(() => {
  outside.closeAllConnections();
  outside.close();
});
test.beforeEach(() => {
  hits = [];
});

/** 실행 칸 주소 아래의 이 경로는 외부 서버로 302 를 냅니다(허용된 주소를 거친 리다이렉트) */
const HOP = "/run/h/hop-to-outside";

function appHtml() {
  const swap = (s: string, from: string, to: string) => {
    expect(s).toContain(from);
    return s.replace(from, () => to);
  };
  let html = readFileSync(new URL("./fixtures/frame-exit.html", import.meta.url), "utf8");
  html = swap(html, '"https://example.com/"', JSON.stringify(outsideUrl));
  return swap(html, 'location.origin + "/"', `location.origin + "${HOP}"`);
}

const frame = (page: Page): FrameLocator => page.frameLocator(`iframe[title="${TITLE}"]`);

/** 본 화면에서 일어난 frame-src 차단을 셉니다. "요청 0건"이 아직 안 보낸 것인지 막힌 것인지 가르려고 */
async function watchBlocks(page: Page) {
  await page.addInitScript(() => {
    if (window.top !== window) return;
    const w = window as unknown as { __blocked: number };
    w.__blocked = 0;
    document.addEventListener("securitypolicyviolation", (e) => {
      if (e.effectiveDirective === "frame-src") w.__blocked++;
    });
  });
  await page.route(`**${HOP}`, (r) =>
    r.fulfill({ status: 302, headers: { location: `${outsideUrl}?how=hop&d=TEST-1234` } }),
  );
}
const blocks = (page: Page) =>
  page.evaluate(() => (window as unknown as { __blocked: number }).__blocked);

/** 버튼을 누르고, 막히거나 나갈 때까지 기다린 뒤 외부 서버가 받은 요청이 없는지 봅니다. */
async function expectBlocked(page: Page, id: string) {
  await expect(frame(page).locator("#count")).toHaveText(/번$/);
  const before = await blocks(page);
  await frame(page).locator(`#${id}`).click();
  await expect.poll(async () => hits.length + (await blocks(page)) - before).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(hits, `${id}: 외부 서버가 받은 요청`).toEqual([]);
  expect(await blocks(page)).toBeGreaterThan(before);
}

async function openMaker(page: Page) {
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await page.getByLabel("코드 붙여 넣기").fill(appHtml());
}

async function upload(page: Page) {
  await openMaker(page);
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  return page.url();
}

for (const way of [...WAYS, "hop"]) {
  test(`올린 앱: 외부로 이동하지 못함 — ${way}`, async ({ page }) => {
    await watchBlocks(page);
    await devLogin(page, `이동 ${way}`);
    await upload(page);
    await expectBlocked(page, way);
  });
}

test("미리보기: 외부로 이동하지 못함", async ({ page }) => {
  await watchBlocks(page);
  await devLogin(page, "이동 미리보기");
  await openMaker(page);
  for (const way of WAYS) {
    await page.getByRole("button", { name: "미리보기", exact: true }).click();
    await expectBlocked(page, way);
    await page.getByRole("button", { name: "미리보기 닫기" }).click();
  }
});

test("링크로 연 앱: 외부로 이동하지 못하고, 저장은 됨", async ({ page, browser }) => {
  await devLogin(page, "이동 링크");
  await upload(page);
  const url = await turnOnLink(page);
  const guest = await joinAsGuest(browser, url, "손님");
  await watchBlocks(guest.page);
  await guest.page.reload();
  await frame(guest.page).locator("#save").click();
  await expect(frame(guest.page).locator("#count")).toHaveText("1번");
  await guest.page.reload();
  await expect(frame(guest.page).locator("#count")).toHaveText("1번");
  await expectBlocked(guest.page, "href");
  await guest.ctx.close();
});

test("CSP 헤더: 본 화면 HTML 에만 있고 API 응답에는 없음", async ({ request }) => {
  const { apiOrigin } = test.info().config.metadata as { apiOrigin: string };
  const csp = async (url: string) =>
    (await request.get(url, { headers: { accept: "text/html" } })).headers()[
      "content-security-policy"
    ];
  // /assets/none: 운영에서는 Worker 를 거치지 않고 화면 HTML 이 대신 나가는 경로
  for (const path of ["/", "/s/1", "/run/a/1", "/assets/none"]) {
    expect(await csp(path), path).toMatch(/^frame-src ('self'|http:\/\/127\.0\.0\.1:8791)$/);
  }
  expect(await csp(`${apiOrigin}/v1/templates`)).toBeUndefined();
  expect(await csp("/run/h/x")).toMatch(/^sandbox .*frame-src 'none'/);
});

test("정상 동작: 열기·저장·앱 안 새로고침·화면 새로고침", async ({ page }) => {
  await watchBlocks(page);
  await devLogin(page, "이동 정상");
  await upload(page);
  const f = frame(page);
  await f.locator("#save").click();
  await expect(f.locator("#count")).toHaveText("1번");
  await f.locator("body").evaluate((b) => b.setAttribute("data-old", "1"));
  await f.locator("#reload").click();
  await expect(f.locator("body:not([data-old])")).toBeVisible();
  await expect(f.locator("#count")).toHaveText("1번");
  await f.locator("#save").click();
  await expect(f.locator("#count")).toHaveText("2번");
  await page.reload();
  await expect(f.locator("#count")).toHaveText("2번");
  expect(await blocks(page)).toBe(0);
});

test("정상 동작: 미리보기 열기와 미리보기 안 새로고침", async ({ page }) => {
  await watchBlocks(page);
  await devLogin(page, "이동 미리보기 정상");
  await openMaker(page);
  await page.getByRole("button", { name: "미리보기", exact: true }).click();
  const f = frame(page);
  await f.locator("#save").click();
  await expect(f.locator("#count")).toHaveText("1번");
  await f.locator("body").evaluate((b) => b.setAttribute("data-old", "1"));
  await f.locator("#reload").click();
  await expect(f.locator("body:not([data-old])")).toBeVisible();
  await expect(f.locator("#count")).toHaveText("1번");
  expect(await blocks(page)).toBe(0);
});
