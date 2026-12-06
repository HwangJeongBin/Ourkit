import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, shot, turnOnLink } from "./helpers";

/**
 * 기본 템플릿 HTML 앱을 링크로 공유: 비회원이 닉네임으로 참여 → 같은 앱을 실행 칸에서 씀.
 * 참여자에게는 설정(⚙️)이 없고, 참여자가 남긴 일정은 만든 사람에게도 보입니다.
 */
test("HTML 템플릿 링크 참여: 가족 여행 일정표(360px)", async ({ page, browser }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await devLogin(page, "민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /가족 여행 일정표/ }).click();
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = page.url();
  const url = await turnOnLink(page);

  const { ctx, page: guest } = await joinAsGuest(browser, url, "이모");
  const guestErrors: string[] = [];
  guest.on("pageerror", (e) => guestErrors.push(e.message));
  await guest.setViewportSize({ width: 360, height: 740 });
  const run = guest.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(run.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  // 참여자는 설정을 바꿀 수 없음
  await expect(run.getByRole("button", { name: "여행 정보" })).toHaveCount(0);
  await run.getByRole("button", { name: "+ 일정 추가" }).click();
  await run.getByLabel("무엇을 하나요?").fill("저녁 - 흑돼지");
  await run.getByRole("button", { name: "추가", exact: true }).click();
  await expect(run.getByText("저녁 - 흑돼지")).toBeVisible();
  await expect(run.getByText("이모님이 적음")).toBeVisible();
  await shot(guest, "html-link-guest");

  // 다시 열어도 참여 상태와 기록이 남음
  await guest.reload();
  await expect(guest.getByText("이모(으)로 참여 중")).toBeVisible();
  await expect(run.getByText("저녁 - 흑돼지")).toBeVisible();

  // 만든 사람(공간 멤버)도 참여자가 남긴 일정을 봄
  await page.goto(appUrl);
  const host = page.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(host.getByText("저녁 - 흑돼지")).toBeVisible();

  // 링크를 끄면 참여자는 더 열 수 없음
  await page.getByRole("link", { name: "공유" }).click();
  await page.getByRole("switch").first().click();
  await expect(page.getByText("링크를 껐어요")).toBeVisible();
  await guest.reload();
  await expect(run.getByText("저녁 - 흑돼지")).toHaveCount(0);

  expect(errors).toEqual([]);
  expect(guestErrors).toEqual([]);
  await ctx.close();
});
