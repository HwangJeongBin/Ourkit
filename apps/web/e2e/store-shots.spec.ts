import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Page, expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, turnOnLink } from "./helpers";

/**
 * Play 스토어용 휴대폰 스크린샷(4-6, 1080×1920 = 360×640 × 3). 판정이 아니라 자료 만들기용입니다.
 *   STORE_SHOTS=1 npx playwright test store-shots
 * 결과: apps/mobile/store/screenshots/*.png (저장소에 커밋)
 *
 * 목업용(shots.so 등 휴대폰 틀에 넣을 화면): 요즘 폰 화면 비율(720×1560 = 360×780)로 찍음.
 *   STORE_SHOTS=tall npx playwright test store-shots
 * 결과: apps/mobile/store/screenshots-tall/*.png (1080×2340)
 */
test.skip(!process.env.STORE_SHOTS, "STORE_SHOTS=1 일 때만");
const tall = process.env.STORE_SHOTS === "tall";
const viewport = { width: 360, height: tall ? 780 : 640 };
test.use({ viewport, deviceScaleFactor: 3 });

const out = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "mobile",
  "store",
  tall ? "screenshots-tall" : "screenshots",
);
async function snap(page: Page, name: string) {
  mkdirSync(out, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, `${name}.png`) });
}

test("스토어 스크린샷", async ({ page, browser }) => {
  test.setTimeout(300_000);
  await devLogin(page, "지민");

  // 버킷리스트: 함께 체크
  await openTemplate(page, /버킷리스트/);
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const boxes = page.getByRole("checkbox");
  await boxes.nth(0).check();
  await boxes.nth(2).check();
  await page.reload(); // "앱을 만들었어요" 알림이 사라지게
  await expect(page.getByRole("checkbox").first()).toBeVisible();
  await snap(page, "03-bucket-list");

  // 퀴즈: 링크로 친구 초대
  await page.goto("/");
  await openTemplate(page, /나를 얼마나 알까 퀴즈/);
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const linkUrl = await turnOnLink(page);
  await page.reload();
  await expect(page.getByTestId("share-url")).toBeVisible();
  // 사진에는 본 주소로 보이게
  await page.getByTestId("share-url").evaluate((el) => {
    el.textContent = (el.textContent ?? "").replace(/^https?:\/\/[^/]+/, "https://ourkit.app");
  });
  await snap(page, "04-share-link");

  // 질문 앱 하나 더 만들어 공간을 채움
  await page.goto("/");
  await openTemplate(page, /나에 대해 답해줘/);
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);

  // 공간: 앱 목록
  await page.goto("/");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await snap(page, "01-space");

  // 새 앱 만들기
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await snap(page, "02-templates");

  // 링크로 들어온 친구는 로그인 없이 참여
  const guest = await joinAsGuest(browser, linkUrl, "하니");
  await guest.page.setViewportSize(viewport);
  await guest.page.getByRole("button", { name: "풀어 보기" }).click();
  await snap(guest.page, "05-guest-quiz");
  await guest.ctx.close();
});
