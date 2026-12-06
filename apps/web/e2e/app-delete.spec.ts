import { expect, test } from "@playwright/test";
import { devLogin, openTemplate } from "./helpers";

/** 앱 지우기: 앱 고치기 화면 맨 아래에서, 확인 창을 거쳐, 지우면 공간 목록에서 사라짐 */
test("앱 지우기: 템플릿 앱과 직접 만든 앱 모두 고치기 화면에서 지움", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await devLogin(page, "지우기민지");

  // 템플릿 앱(엔진 편집 화면)
  await openTemplate(page, /장보기 리스트/);
  await page.getByLabel("제목", { exact: true }).fill("지울 장보기");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const tplUrl = page.url();
  await page.getByRole("link", { name: "앱 고치기" }).click();
  await page.getByRole("button", { name: "앱 지우기" }).click();
  // 취소하면 그대로
  await page.getByRole("button", { name: "취소" }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole("button", { name: "앱 지우기" }).click();
  await expect(page.getByText("지운 앱은 되돌릴 수 없어요")).toBeVisible();
  await page.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await expect(page.getByText("앱을 지웠어요")).toBeVisible();
  await expect(page.getByText("지울 장보기")).toHaveCount(0);
  await page.goto(tplUrl);
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByTestId("checklist-item")).toHaveCount(0);

  // 직접 만든 앱(HTML 고치기 화면)
  await page.goto(new URL(tplUrl).origin);
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await page
    .getByLabel("코드 붙여 넣기")
    .fill("<title>지울 메모</title><p>안녕</p><script>ourkit.ready()</script>");
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "앱 고치기" }).click();
  await page.getByRole("button", { name: "앱 지우기" }).click();
  await page.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await expect(page.getByText("지울 메모")).toHaveCount(0);
  await ctx.close();
});

/** 고치기 화면까지 가지 않아도: 공간 앱 목록의 ⋯ 메뉴, 앱 화면 위 막대의 휴지통 */
test("앱 지우기: 공간 목록 메뉴와 앱 화면 위 막대에서도 바로", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await devLogin(page, "목록지우기");
  const make = async (title: string) => {
    await page.goto("/");
    await openTemplate(page, /장보기 리스트/);
    await page.getByLabel("제목", { exact: true }).fill(title);
    await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
    await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  };

  // ① 앱 화면 위 막대의 휴지통
  await make("막대에서 지울 앱");
  await page.getByRole("button", { name: "앱 지우기" }).click();
  await page.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await expect(page.getByText("막대에서 지울 앱")).toHaveCount(0);

  // ② 공간 앱 목록의 ⋯ 메뉴(앱을 열지 않고)
  await make("목록에서 지울 앱");
  await page.getByRole("link", { name: "뒤로" }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  const spaceUrl = page.url();
  await page.getByRole("button", { name: "목록에서 지울 앱 메뉴" }).click();
  const menu = page.getByRole("alertdialog");
  await expect(menu.getByRole("link", { name: /앱 고치기/ })).toBeVisible();
  await menu.getByRole("button", { name: /앱 지우기/ }).click();
  await expect(menu).toContainText("지운 앱은 되돌릴 수 없어요");
  await page.screenshot({ path: "test-results/app-menu-delete.png" });
  await menu.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(page.getByText("앱을 지웠어요")).toBeVisible();
  await expect(page).toHaveURL(spaceUrl);
  await expect(page.getByText("목록에서 지울 앱")).toHaveCount(0);
  await ctx.close();
});
