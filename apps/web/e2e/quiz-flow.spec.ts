import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, shot, turnOnLink } from "./helpers";

test("퀴즈: 정답을 고르고 만들면, 비회원이 풀고 점수·정답·순위를 본다", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await openTemplate(owner, /나를 얼마나 알까/);

  // 1번 정답을 '치킨'(2번 선택지)으로
  await owner.getByLabel("문제 1 정답: 2번", { exact: true }).check();
  await expect(owner.getByLabel("문제 1 선택지 2", { exact: true })).toHaveValue("치킨");
  await shot(owner, "q01-editor");

  // 미리보기에서 풀어 보기(저장되지 않음)
  await owner.getByRole("tab", { name: "미리보기" }).click();
  await owner.getByRole("button", { name: "풀어 보기" }).click();
  await owner.getByRole("radio", { name: "치킨" }).check();
  for (let i = 0; i < 4; i++) {
    await owner.getByRole("button", { name: "다음" }).click();
    await owner.getByRole("radio").first().check();
  }
  await owner.getByRole("button", { name: "제출하기" }).click();
  await expect(owner.getByTestId("quiz-score")).toContainText("다 맞혔어요!");
  await owner.getByRole("tab", { name: "편집" }).click();

  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();

  // 링크(퀴즈는 닉네임 꼭 받기가 기본)
  const linkUrl = await turnOnLink(owner);
  await expect(owner.getByRole("radio", { name: /닉네임 꼭 받기/ })).toBeChecked();

  // 비회원: 1번만 틀리게(떡볶이) → 4 / 5
  const { ctx: guestCtx, page: guest } = await joinAsGuest(browser, linkUrl, "하니");
  await guest.getByRole("button", { name: "풀어 보기" }).click();
  await expect(guest.getByRole("button", { name: "다음" })).toBeDisabled();
  await guest.getByRole("radio", { name: "떡볶이" }).check();
  await shot(guest, "q02-question");
  for (let i = 0; i < 4; i++) {
    await guest.getByRole("button", { name: "다음" }).click();
    await guest.getByRole("radio").first().check();
  }
  await guest.getByRole("button", { name: "제출하기" }).click();
  await expect(guest.getByTestId("quiz-score")).toContainText("4");
  await expect(guest.getByTestId("quiz-score")).toContainText("5문제 중 4개 맞혔어요");
  await expect(guest.getByText("정답: 치킨")).toBeVisible();
  await expect(guest.getByTestId("quiz-rank")).toHaveCount(1);
  await shot(guest, "q03-result");

  // 새로 고쳐도 결과(한 번만 풀 수 있음)
  await guest.reload();
  await expect(guest.getByTestId("quiz-score")).toBeVisible();
  await expect(guest.getByRole("button", { name: "풀어 보기" })).toHaveCount(0);

  // 만든 사람: 순위에서 보고, 제출을 지울 수 있음
  await owner.goto(appUrl);
  await owner.getByRole("button", { name: "순위 보기" }).click();
  const rank = owner.getByTestId("quiz-rank");
  await expect(rank).toHaveCount(1);
  await expect(rank).toContainText("하니");
  await expect(rank).toContainText("4 / 5");
  await shot(owner, "q04-ranking");
  await owner.getByRole("button", { name: "하니 제출 지우기" }).click();
  await owner.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(owner.getByText("아직 푼 사람이 없어요.")).toBeVisible();

  await ownerCtx.close();
  await guestCtx.close();
});
