import { type Browser, type Page, expect } from "@playwright/test";

/** E2E_SHOTS=폴더 를 주면 주요 화면을 찍어 둡니다(눈으로 확인용). */
export async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

export async function devLogin(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("개발용 이름").fill(name);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
}

/** 로그인한 사람이 내 공간에서 템플릿을 골라 편집 화면까지 갑니다. */
export async function openTemplate(page: Page, templateName: string | RegExp) {
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: templateName }).click();
  await expect(page.getByLabel("제목", { exact: true })).toBeVisible();
}

/** 앱 화면에서 공유 화면으로 가 링크를 켜고 주소를 돌려줍니다. */
export async function turnOnLink(page: Page) {
  await page.getByRole("link", { name: "공유" }).click();
  await page.getByRole("switch").first().click();
  const url = (await page.getByTestId("share-url").textContent())?.trim() ?? "";
  expect(url).toMatch(/\/l\/[A-Za-z0-9_-]{22}$/);
  return url;
}

/** 새 브라우저(쿠키 없음)로 링크에 닉네임을 넣고 참여합니다. */
export async function joinAsGuest(browser: Browser, linkUrl: string, nickname: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(linkUrl);
  await page.getByLabel("닉네임").fill(nickname);
  await page.getByRole("button", { name: "참여하기" }).click();
  await expect(page.getByText(`${nickname}(으)로 참여 중`)).toBeVisible();
  return { ctx, page };
}
