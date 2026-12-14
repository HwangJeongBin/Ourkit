import { type Browser, type Page, expect, test } from "@playwright/test";

/** E2E_SHOTS=폴더 를 주면 주요 화면을 찍어 둡니다(눈으로 확인용). */
export async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

/**
 * 개발용으로 로그인합니다. 새 사용자는 공간 없이 시작해 홈에 '누구와 쓸까요?'가 뜨므로,
 * 다른 흐름을 보는 테스트를 위해 기본으로 '내 공간'(친구·모임)을 하나 만들어 둡니다.
 * 온보딩 자체를 볼 때는 { space: false }.
 */
export async function devLogin(page: Page, name: string, opts: { space?: boolean } = {}) {
  await page.goto("/");
  await page.getByLabel("개발용 이름").fill(name);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByRole("heading", { name: /누구와 쓸까요\?|내 공간/ })).toBeVisible();
  if (opts.space === false) return;
  if (await page.getByRole("heading", { name: "누구와 쓸까요?" }).isVisible()) {
    const apiOrigin = test.info().config.metadata.apiOrigin as string;
    const status = await page.evaluate(async (origin) => {
      const r = await fetch(`${origin}/v1/spaces`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "내 공간", kind: "friends" }),
      });
      return r.status;
    }, apiOrigin);
    expect(status).toBe(201);
    await page.reload();
  }
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
}

/** 로그인한 사람이 내 공간에서 템플릿을 골라 편집 화면까지 갑니다. */
export async function openTemplate(page: Page, templateName: string | RegExp) {
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await pickTemplate(page, templateName);
  await expect(page.getByLabel("제목", { exact: true })).toBeVisible();
}

/**
 * 공간 화면에서 '새 앱 만들기'를 눌러 앱을 고릅니다(결정 2026-12-14).
 * 추천 4개에 있으면 바로 누르고, 없으면 '스토어에서 더 보기' → 분류를 돌며 찾아 그 공간에 가져옵니다.
 */
export async function pickTemplate(page: Page, name: string | RegExp) {
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  const more = page.getByRole("link", { name: "스토어에서 더 보기" });
  await expect(more).toBeVisible();
  const direct = page.getByRole("link", { name });
  if ((await direct.count()) > 0) {
    await direct.first().click();
    return;
  }
  await more.click();
  for (const chip of ["커플", "친구·모임", "가족", "기타"]) {
    const button = page.getByRole("button", { name: chip, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    const item = page.getByRole("link", { name });
    if ((await item.count()) > 0) {
      await item.first().click();
      break;
    }
  }
  await page.getByRole("button", { name: /’에 가져오기$/ }).click();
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
