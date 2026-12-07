import { type Page, expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, turnOnLink } from "./helpers";

/**
 * 즉시 반영(⑫ 3-2): 두 사람이 같은 앱을 열고 한쪽이 쓰면 2초 안에 다른 쪽에 보입니다.
 * 보조 다시 불러오기는 10초(연결 전)·60초(연결 중)라, 2초 안에 보이면 실시간 알림 덕분입니다.
 */
const FAST = { timeout: 2_000 };

/** 이 화면의 실시간 연결이 열려 hello 를 받으면 끝나는 약속. 화면을 열기 전에 불러 둡니다. */
function liveReady(page: Page) {
  return new Promise<void>((resolve) => {
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/live")) return;
      ws.on("framereceived", (f) => {
        if (String(f.payload).includes('"t":"hello"')) resolve();
      });
    });
  });
}

test("기본 엔진(롤링페이퍼): 멤버와 링크 참여자가 서로 쓴 카드를 바로 봄", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await openTemplate(owner, /^롤링페이퍼/);
  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();
  const linkUrl = await turnOnLink(owner);
  await owner.getByText("모두에게 공개", { exact: true }).click();
  await expect(owner.getByRole("radio", { name: /모두에게 공개/ })).toBeChecked();

  const ownerLive = liveReady(owner);
  await owner.goto(appUrl);
  await expect(owner.getByTestId("message-count")).toHaveText("메시지 0개");
  await ownerLive;

  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  const guestLive = liveReady(guest);
  await guest.goto(linkUrl);
  await guest.getByLabel("닉네임").fill("하니");
  await guest.getByRole("button", { name: "참여하기" }).click();
  await expect(guest.getByText("하니(으)로 참여 중")).toBeVisible();
  await guestLive;

  // 참여자가 남기면 → 만든 사람 화면에 바로
  await guest.getByLabel("메시지", { exact: true }).fill("늘 고마워");
  await guest.getByRole("button", { name: "남기기" }).click();
  await expect(guest.getByTestId("message-card")).toHaveCount(1);
  await expect(owner.getByText("늘 고마워")).toBeVisible(FAST);

  // 만든 사람이 남기면 → 참여자 화면에 바로
  await owner.getByLabel("메시지", { exact: true }).fill("생일 축하해!");
  await owner.getByRole("button", { name: "남기기" }).click();
  await expect(guest.getByText("생일 축하해!")).toBeVisible(FAST);

  await ownerCtx.close();
  await guestCtx.close();
});

test("HTML 앱(가족 여행 일정표): 참여자가 남긴 일정이 만든 사람 실행 칸에 바로", async ({
  page,
  browser,
}) => {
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

  const hostLive = liveReady(page);
  await page.goto(appUrl);
  const host = page.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(host.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  await hostLive;

  const { ctx, page: guest } = await joinAsGuest(browser, url, "이모");
  const run = guest.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(run.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  await run.getByRole("button", { name: "+ 일정 추가" }).click();
  await run.getByLabel("무엇을 하나요?").fill("저녁 - 흑돼지");
  await run.getByRole("button", { name: "추가", exact: true }).click();
  await expect(run.getByText("저녁 - 흑돼지")).toBeVisible();

  await expect(host.getByText("저녁 - 흑돼지")).toBeVisible(FAST);
  await ctx.close();
});
