import { type Page, expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 어디서나 떠 있는 탭(결정 2026-12-15): 둘러보는 화면(공간·새 앱 고르기·앱 소개 포함)에는 탭이 뜨고,
 * 앱 만들기 같은 한 가지 일 화면에는 없음. 탭마다 마지막에 보던 화면을 기억하고,
 * 지금 탭을 다시 누르면 그 탭의 첫 화면으로. 기억한 공간이 없어졌으면 홈으로.
 */
const SIZES = [
  { name: "phone", width: 390, height: 844 },
  { name: "laptop", width: 1280, height: 800 },
] as const;

const menu = (page: Page) => page.getByRole("navigation", { name: "주요 메뉴" });
const tab = (page: Page, name: string) => menu(page).getByRole("link", { name });

for (const size of SIZES) {
  test(`탭(${size.name}): 공간에서도 뜨고, 탭마다 마지막 화면 기억`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await devLogin(page, `탭${size.name}`);

    // 공간에 들어가도 탭이 있고 '내 공간'이 켜짐
    await page.getByRole("link", { name: /내 공간.*친구·모임/ }).click();
    await expect(page).toHaveURL(/\/s\/[^/]+$/);
    const spaceUrl = page.url();
    await expect(tab(page, "내 공간")).toHaveAttribute("aria-current", "page");

    // 새 앱 고르기에도 탭
    await page.getByRole("link", { name: "새 앱 만들기" }).first().click();
    await expect(page).toHaveURL(/\/new$/);
    await expect(tab(page, "내 공간")).toHaveAttribute("aria-current", "page");
    await page.goBack();
    await expect(page).toHaveURL(spaceUrl);

    // 스토어에서 앱 소개까지 갔다가
    await tab(page, "스토어").click();
    await expect(tab(page, "스토어")).toHaveAttribute("aria-current", "page");
    await page
      .getByRole("link", { name: /장보기 리스트/ })
      .first()
      .click();
    await expect(page).toHaveURL(/\/store\/grocery-list$/);
    // 휴대폰: 가져오기 버튼은 탭 바로 위(겹치지 않음)
    const add = await page.getByRole("button", { name: "공간에 가져오기" }).boundingBox();
    const nav = await menu(page).boundingBox();
    if (!add || !nav) throw new Error("버튼이나 탭이 없어요");
    if (size.name === "phone") expect(add.y + add.height).toBeLessThanOrEqual(nav.y);
    await shot(page, `tabs-${size.name}-item`);

    // '내 공간'을 누르면 아까 그 공간으로
    await tab(page, "내 공간").click();
    await expect(page).toHaveURL(spaceUrl);
    await shot(page, `tabs-${size.name}-space`);
    // 한 번 더 누르면 공간 목록(홈)
    await tab(page, "내 공간").click();
    await expect(page).toHaveURL(/\/$/);
    // '스토어'는 보던 앱 소개를 기억
    await tab(page, "스토어").click();
    await expect(page).toHaveURL(/\/store\/grocery-list$/);
    // 한 번 더 누르면 스토어 첫 화면
    await tab(page, "스토어").click();
    await expect(page).toHaveURL(/\/store$/);

    // 한 가지 일을 하는 화면(앱 만들기)에는 탭이 없음
    await tab(page, "내 공간").click();
    await tab(page, "내 공간").click();
    await page.goto(`${new URL(spaceUrl).pathname}/new/grocery-list`);
    await expect(page.getByRole("button", { name: "공간에 올리기" }).first()).toBeVisible();
    await expect(menu(page)).toHaveCount(0);
  });
}

test("탭: 기억한 공간에서 그새 나왔으면 '내 공간'은 홈으로", async ({ page }) => {
  await devLogin(page, "탭나감");
  await page.getByRole("link", { name: /내 공간.*친구·모임/ }).click();
  await expect(page).toHaveURL(/\/s\/[^/]+$/);
  const spaceId = new URL(page.url()).pathname.split("/")[2];

  await tab(page, "스토어").click();
  await expect(page).toHaveURL(/\/store$/);
  const apiOrigin = test.info().config.metadata.apiOrigin as string;
  const status = await page.evaluate(
    async ([origin, id]) => {
      const r = await fetch(`${origin}/v1/spaces/${id}/leave`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      return r.status;
    },
    [apiOrigin, spaceId],
  );
  expect(status).toBe(200);

  await tab(page, "내 공간").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
