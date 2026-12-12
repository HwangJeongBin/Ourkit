import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 개인정보처리방침(4-6, 360px): 로그인 없이 /privacy 로 열리고, Play 의 계정 삭제 URL(/privacy#delete)은
 * 탈퇴 안내 위치로 바로 감. 로그인 화면과 내 정보에서 들어갈 수 있음.
 */
test("개인정보처리방침은 로그인 없이 열리고 #delete 는 탈퇴 안내로 감", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();

  await page.goto("/privacy#delete");
  const del = page.getByRole("heading", { name: "4. 계정과 정보 지우기" });
  await expect(del).toBeInViewport();
  await expect(page.getByText("내 정보 > 회원 탈퇴")).toBeVisible();
  await shot(page, "privacy-delete");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "privacy-top");

  // 로그인 화면에서 들어가기
  await page.goto("/login");
  await page.getByRole("link", { name: "개인정보처리방침" }).click();
  await expect(page.getByRole("heading", { name: "1. 받는 정보와 쓰는 곳" })).toBeVisible();

  // 내 정보에서 들어가기
  await devLogin(page, "방침보기");
  await page.goto("/me");
  await page.getByRole("link", { name: "개인정보처리방침" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await ctx.close();
});
