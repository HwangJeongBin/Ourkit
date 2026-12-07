import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, shot, turnOnLink } from "./helpers";

test("메시지: 롤링페이퍼에 멤버·비회원이 카드를 남기고, 자기 카드만 고친다", async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await openTemplate(owner, /^롤링페이퍼/);
  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();

  await owner.getByLabel("메시지", { exact: true }).fill("생일 축하해!");
  await owner.getByRole("radio", { name: "분홍" }).check();
  await owner.getByRole("button", { name: "남기기" }).click();
  await expect(owner.getByTestId("message-card")).toHaveCount(1);

  // 모두에게 공개 링크
  const linkUrl = await turnOnLink(owner);
  await owner.getByText("모두에게 공개", { exact: true }).click();
  await expect(owner.getByRole("radio", { name: /모두에게 공개/ })).toBeChecked();

  const { ctx: guestCtx, page: guest } = await joinAsGuest(browser, linkUrl, "하니");
  await expect(guest.getByTestId("message-card")).toHaveCount(1);
  // 남의 카드는 고칠 수 없음
  await expect(guest.getByRole("button", { name: "메시지 고치기" })).toHaveCount(0);
  await guest.getByLabel("메시지", { exact: true }).fill("늘 고마워");
  await guest.getByRole("button", { name: "남기기" }).click();
  await expect(guest.getByTestId("message-card")).toHaveCount(2);
  await expect(guest.getByTestId("message-card").first()).toContainText("늘 고마워");

  // 내 카드 고치기
  await guest.getByRole("button", { name: "메시지 고치기" }).click();
  await guest.getByLabel("메시지 고치기").fill("늘 고마워, 사랑해");
  await guest.getByRole("button", { name: "저장", exact: true }).click();
  await expect(guest.getByText("늘 고마워, 사랑해")).toBeVisible();
  await shot(guest, "m01-guest");

  // 만든 사람: 두 카드가 보이고, 남의 카드도 지울 수 있음(고치기는 자기 것만)
  await owner.goto(appUrl);
  await expect(owner.getByTestId("message-count")).toHaveText("메시지 2개");
  await expect(owner.getByRole("button", { name: "메시지 고치기" })).toHaveCount(1);
  await expect(owner.getByRole("button", { name: "메시지 지우기" })).toHaveCount(2);
  await shot(owner, "m02-owner");
  await owner.getByRole("button", { name: "메시지 지우기" }).first().click();
  await owner.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(owner.getByTestId("message-card")).toHaveCount(1);
  await expect(owner.getByText("생일 축하해!")).toBeVisible();

  await ownerCtx.close();
  await guestCtx.close();
});
