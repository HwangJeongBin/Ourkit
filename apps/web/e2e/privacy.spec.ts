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
  await expect(page.getByRole("link", { name: "ourkit.app@gmail.com" })).toHaveAttribute(
    "href",
    "mailto:ourkit.app@gmail.com",
  );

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

/** 스토어 심사용 로그인: 바구니를 5번 누르면 코드 칸이 나오고, 맞는 코드면 심사 계정으로 들어감 */
test("심사용 로그인은 숨어 있다가 코드로 들어감", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("심사용 코드")).toHaveCount(0);
  for (let i = 0; i < 5; i++) await page.getByTestId("login-logo").click();
  await page.getByLabel("심사용 코드").fill("틀린 코드");
  await page.getByRole("button", { name: "로그인" }).last().click();
  await expect(page.getByText("코드가 맞지 않아요.")).toBeVisible();
  // apps/api/scripts/e2e-server.ts 의 테스트 전용 값
  await page.getByLabel("심사용 코드").fill("e2e-review-code-0123456789abcdef");
  await page.getByRole("button", { name: "로그인" }).last().click();
  // 심사 계정도 처음엔 공간이 없어 온보딩을 봄
  await expect(page.getByRole("heading", { name: "누구와 쓸까요?" })).toBeVisible();
});

test("만 14세 이상에 체크해야 카카오 로그인이 되고, 체크는 이 기기에 남음", async ({ page }) => {
  await page.goto("/login");
  const kakao = page.getByRole("button", { name: "카카오로 시작하기" });
  await expect(kakao).toBeDisabled();
  await expect(page.getByText("만 14세 이상만 가입할 수 있어요", { exact: false })).toBeVisible();

  await page.getByLabel("만 14세 이상이에요").check();
  await expect(
    page
      .getByRole("button", { name: "카카오로 시작하기" })
      .or(page.getByRole("link", { name: "카카오로 시작하기" })),
  ).toBeEnabled();

  await page.reload();
  await expect(page.getByLabel("만 14세 이상이에요")).toBeChecked();
});
