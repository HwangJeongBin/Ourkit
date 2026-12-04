import { TEMPLATES } from "@ourkit/schema";
import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, shot, turnOnLink } from "./helpers";

/**
 * 작은 휴대폰(360×740)에서 주요 화면을 돌며 스크린샷을 찍습니다(눈으로 확인용, 판정 없음).
 *   E2E_TOUR=1 E2E_SHOTS=폴더 npx playwright test mobile-tour
 * 가로 스크롤이 생기는 화면만 실패로 봅니다.
 */
test.skip(!process.env.E2E_TOUR, "E2E_TOUR=1 일 때만");
test.use({ viewport: { width: 360, height: 740 }, deviceScaleFactor: 1 });

async function noHorizontalScroll(page: import("@playwright/test").Page, where: string) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over, `${where}: 가로로 넘침`).toBeLessThanOrEqual(0);
}

test("작은 휴대폰 화면 둘러보기", async ({ page, browser }) => {
  test.setTimeout(600_000);
  // 테스트용 크롬엔 공유 시트가 없어 휴대폰처럼 흉내 냄. E2E_NO_SHARE=1 이면 없는 그대로(카카오톡 인앱 등)
  if (!process.env.E2E_NO_SHARE) {
    await page.addInitScript(() => {
      if (!navigator.share) Object.assign(Navigator.prototype, { share: async () => {} });
    });
  }
  await page.goto("/");
  await shot(page, "t00-login");
  await devLogin(page, "민지");
  await shot(page, "t01-home");

  let linkUrl = "";
  let sharedChecklist = false;
  for (const t of TEMPLATES) {
    await page.goto("/");
    await openTemplate(page, new RegExp(t.name));
    if (t === TEMPLATES[0]) {
      await page.goBack();
      await shot(page, "t02-templates");
      await page.getByRole("link", { name: new RegExp(t.name) }).click();
    }
    await noHorizontalScroll(page, `${t.id} 편집`);
    await shot(page, `t10-${t.id}-editor`);
    await page.getByRole("tab", { name: "미리보기" }).click();
    await shot(page, `t11-${t.id}-preview`);
    await page.getByRole("tab", { name: "편집" }).click();
    await page.getByRole("button", { name: /저장하고 공간에 올리기/ }).click();
    await expect(page.getByRole("link", { name: "공유" })).toBeVisible();
    await noHorizontalScroll(page, `${t.id} 앱`);
    await shot(page, `t12-${t.id}-app`);
    if (t.engine === "quiz") {
      linkUrl = await turnOnLink(page);
      await shot(page, "t13-share-quiz");
    }
    if (t.engine === "checklist" && !sharedChecklist) {
      sharedChecklist = true;
      await page.getByRole("link", { name: "공유" }).click();
      await shot(page, `t13-share-${t.id}`);
    }
  }

  await page.goto("/");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await shot(page, "t03-space");
  await page.getByRole("button", { name: "초대 링크 만들기" }).click();
  await expect(page.getByTestId("invite-url")).toContainText("/i/");
  await expect(page.getByRole("button", { name: "복사" })).toBeVisible();
  await noHorizontalScroll(page, "초대 링크");
  await shot(page, "t04-space-invite");

  const guest = await joinAsGuest(browser, linkUrl, "하니");
  await guest.page.setViewportSize({ width: 360, height: 740 });
  await noHorizontalScroll(guest.page, "링크 참여");
  await shot(guest.page, "t20-guest-quiz");
  await guest.ctx.close();
});
