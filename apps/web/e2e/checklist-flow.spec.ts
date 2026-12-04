import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, shot, turnOnLink } from "./helpers";

test("체크리스트: 처음 항목으로 만들고, 링크 권한 단계에 따라 비회원이 체크·추가한다", async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await openTemplate(owner, /장보기 리스트/);

  // 처음 항목 하나 더 넣고, 미리보기에서 체크해 봄(저장되지 않음)
  await owner.getByRole("button", { name: "항목 추가" }).click();
  await owner.getByLabel("처음 항목 4", { exact: true }).fill("김");
  await shot(owner, "c01-editor");
  await owner.getByRole("tab", { name: "미리보기" }).click();
  await owner.getByRole("checkbox", { name: /우유/ }).check();
  await expect(owner.getByText("나 (미리보기) 님이 체크")).toBeVisible();
  await owner.getByRole("tab", { name: "편집" }).click();
  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();

  // 멤버: 처음 항목 4개, 체크하면 진행률과 체크한 사람
  await expect(owner.getByTestId("checklist-item")).toHaveCount(4);
  await expect(owner.getByTestId("checklist-progress")).toHaveText("0 / 4 완료");
  await owner.getByRole("checkbox", { name: /계란/ }).check();
  await expect(owner.getByText("민지 님이 체크")).toBeVisible();
  await expect(owner.getByTestId("checklist-progress")).toHaveText("1 / 4 완료");
  await shot(owner, "c02-app");

  // 링크: 체크하기(닉네임은 꼭 받음으로 고정)
  const linkUrl = await turnOnLink(owner);
  await owner.getByText("체크하기", { exact: true }).click();
  await expect(owner.getByText("닉네임을 꼭 받아요.", { exact: false })).toBeVisible();
  await expect(owner.getByRole("radio", { name: /닉네임 꼭 받기/ })).toBeChecked();
  await shot(owner, "c03-share");

  const { ctx: guestCtx, page: guest } = await joinAsGuest(browser, linkUrl, "하니");
  await expect(guest.getByTestId("checklist-item")).toHaveCount(4);
  await expect(guest.getByLabel("새 항목")).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "우유 고치기" })).toHaveCount(0);
  await guest.getByRole("checkbox", { name: /우유/ }).check();
  await expect(guest.getByText("하니 님이 체크")).toBeVisible();

  // 링크: 체크하기 + 항목 추가 → 비회원이 추가하고, 자기 항목만 고칠 수 있음
  await owner.getByText("체크하기 + 항목 추가", { exact: true }).click();
  await expect(owner.getByRole("radio", { name: /체크하기 \+ 항목 추가/ })).toBeChecked();
  await guest.reload();
  await guest.getByLabel("새 항목").fill("김치");
  await guest.getByRole("button", { name: "항목 추가" }).click();
  await expect(guest.getByTestId("checklist-item")).toHaveCount(5);
  await expect(guest.getByRole("button", { name: "김치 고치기" })).toBeVisible();
  await expect(guest.getByRole("button", { name: "두부 고치기" })).toHaveCount(0);
  await shot(guest, "c04-guest");

  // 만든 사람에게도 보임
  await owner.goto(appUrl);
  await expect(owner.getByTestId("checklist-item")).toHaveCount(5);
  await expect(owner.getByText("하니 님이 체크")).toBeVisible();
  await expect(owner.getByTestId("checklist-progress")).toHaveText("2 / 5 완료");

  await ownerCtx.close();
  await guestCtx.close();
});
