import { expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

/** 회원 탈퇴(4-1): 내 정보 → 안내 확인 → 탈퇴 → 로그인 화면, 같은 이름으로 다시 들어오면 새 계정 */
test("내 정보에서 탈퇴하면 로그인 화면으로, 다시 로그인하면 새 계정", async ({ page }) => {
  await devLogin(page, "탈퇴민지");
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  // 새 공간 창 안에서만 찾음: 뒤의 홈 추천 앱 카드에도 '친구·모임' 분류가 있음
  const sheet = page.getByRole("alertdialog", { name: "새 공간 만들기" });
  await sheet.getByText("친구·모임", { exact: true }).click();
  await sheet.getByLabel("새 공간 이름").fill("동아리");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\//);
  await page.goto("/");
  await expect(page.getByRole("link", { name: /동아리/ })).toBeVisible();

  await page.getByRole("link", { name: "내 정보" }).click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(page.getByText("탈퇴민지")).toBeVisible();
  await expect(page.getByText(/'탈퇴한 사용자'로 보여요/)).toBeVisible();

  // 취소하면 그대로
  await page.getByRole("button", { name: "회원 탈퇴" }).click();
  await page.getByRole("button", { name: "취소" }).click();
  await expect(page).toHaveURL(/\/me$/);

  await page.getByRole("button", { name: "회원 탈퇴" }).click();
  await expect(page.getByRole("alertdialog")).toContainText("정말 탈퇴할까요?");
  await page.getByRole("button", { name: "탈퇴하기" }).click();
  await expect(page.getByText("탈퇴했어요.")).toBeVisible();
  await expect(
    page
      .getByRole("button", { name: "카카오로 시작하기" })
      .or(page.getByRole("link", { name: "카카오로 시작하기" })),
  ).toBeVisible();

  // 다시 들어오면 새 계정(전에 만든 공간이 없음)
  await devLogin(page, "탈퇴민지");
  await expect(page.getByRole("link", { name: /동아리/ })).toHaveCount(0);
});
