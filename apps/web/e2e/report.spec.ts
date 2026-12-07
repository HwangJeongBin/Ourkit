import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, turnOnLink } from "./helpers";

/** 공개 링크 신고(4-1): 서로 다른 3명이 신고하면 링크가 닫히고, 만든 사람에게 안내가 보입니다. */
test("링크 참여자 3명이 신고하면 링크가 잠시 닫힘", async ({ page, browser }) => {
  await devLogin(page, "민지");
  await openTemplate(page, /^롤링페이퍼/);
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = page.url();
  const url = await turnOnLink(page);

  const guests = [];
  for (const [i, name] of ["하니", "준호", "소라"].entries()) {
    const g = await joinAsGuest(browser, url, name);
    guests.push(g);
    await g.page.getByRole("button", { name: "신고하기" }).click();
    const dialog = g.page.getByRole("alertdialog", { name: "이 앱 신고하기" });
    // 사유를 고르지 않으면 안내
    await dialog.getByRole("button", { name: "신고하기" }).click();
    await expect(dialog.getByText("신고하는 까닭을 골라 주세요.")).toBeVisible();
    await dialog.getByText(i === 0 ? "스팸·광고" : "괴롭힘·혐오").click();
    await dialog.getByLabel("자세한 내용 (선택)").fill("이상한 글이 있어요");
    await dialog.getByRole("button", { name: "신고하기" }).click();
    await expect(g.page.getByText("신고했어요. 확인한 뒤 조치할게요.")).toBeVisible();
    await expect(dialog).toBeHidden();
  }

  const first = guests[0]?.page;
  if (!first) throw new Error("참여자가 없음");
  await first.reload();
  await expect(first.getByRole("heading", { name: "이 링크는 열 수 없어요" })).toBeVisible();
  await expect(first.getByText("신고가 접수되어 링크를 잠시 닫았어요.")).toBeVisible();

  // 만든 사람: 앱은 그대로, 공유 화면에 닫힘 안내·주소 숨김
  await page.goto(appUrl);
  await expect(page.getByTestId("message-count")).toHaveText("메시지 0개");
  await page.getByRole("link", { name: "공유" }).click();
  await expect(page.getByTestId("link-blocked")).toBeVisible();
  await expect(page.getByTestId("share-url")).toHaveCount(0);

  for (const g of guests) await g.ctx.close();
});
