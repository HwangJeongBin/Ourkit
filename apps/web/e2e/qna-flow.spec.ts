import { type Page, expect, test } from "@playwright/test";

/** E2E_SHOTS=폴더 를 주면 주요 화면을 찍어 둡니다(눈으로 확인용). */
async function shot(page: Page, name: string) {
  const dir = process.env.E2E_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

async function devLogin(page: Page, name: string) {
  await page.goto("/");
  await page.getByLabel("개발용 이름").fill(name);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
}

test("템플릿으로 앱을 만들고, 비회원이 링크로 답하면 만든 사람이 본다", async ({
  browser,
  baseURL,
}) => {
  // ── 만든 사람: 로그인 → 내 공간 → 템플릿 → 편집 → 미리보기 → 저장
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");

  await shot(owner, "01-home");
  await owner
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await owner.getByRole("link", { name: /새 앱 만들기/ }).click();
  await shot(owner, "02-templates");
  await owner.getByRole("link", { name: /나에 대해 답해줘/ }).click();
  await shot(owner, "03-editor");

  await owner.getByLabel("제목", { exact: true }).fill("e2e 나에 대해");
  await owner.getByLabel("질문 1", { exact: true }).fill("나의 첫인상은?");

  await owner.getByRole("tab", { name: "미리보기" }).click();
  await owner.getByRole("button", { name: "답하러 가기" }).click();
  await expect(owner.getByRole("heading", { name: "나의 첫인상은?" })).toBeVisible();
  await shot(owner, "04-preview");
  await owner.getByRole("tab", { name: "편집" }).click();

  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();

  // ── 링크 켜기
  await owner.getByRole("link", { name: "공유" }).click();
  await owner.getByRole("switch").first().click();
  const linkUrl = (await owner.getByTestId("share-url").textContent())?.trim() ?? "";
  await shot(owner, "05-share");
  expect(linkUrl).toMatch(new RegExp(`^${baseURL}/l/[A-Za-z0-9_-]{22}$`));

  // ── 비회원: 새 브라우저(쿠키 없음)로 링크 열기 → 닉네임 → 답하기
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  await guest.goto(linkUrl);
  await shot(guest, "06-join");
  await guest.getByLabel("닉네임").fill("하니");
  await guest.getByRole("button", { name: "참여하기" }).click();
  await guest.getByRole("button", { name: "답하러 가기" }).click();
  await guest.getByLabel("답").fill("밝고 다정해 보였어");
  await shot(guest, "07-question");
  await guest.getByRole("button", { name: "다음" }).click();
  for (let i = 0; i < 3; i++) await guest.getByRole("button", { name: "건너뛰기" }).click();
  await guest.getByRole("button", { name: "건너뛰고 마치기" }).click();
  await expect(guest.getByTestId("qna-answer")).toHaveCount(1);
  await expect(guest.getByText("밝고 다정해 보였어")).toBeVisible();

  // 새로 고쳐도 같은 참여자로 남음(쿠키)
  await guest.reload();
  await expect(guest.getByText("하니(으)로 참여 중")).toBeVisible();

  // ── 만든 사람: 답이 모였는지 확인
  await owner.goto(appUrl);
  await owner.getByRole("button", { name: "모인 답 보기" }).click();
  const answer = owner.getByTestId("qna-answer");
  await expect(answer).toHaveCount(1);
  await expect(answer).toContainText("밝고 다정해 보였어");
  await expect(answer).toContainText("하니");
  await shot(owner, "08-results");

  // ── 단독 실행 화면(/run)도 열림
  await owner.goto(appUrl.replace("/a/", "/run/a/"));
  await expect(owner.getByRole("button", { name: "답하러 가기" })).toBeVisible();

  await ownerCtx.close();
  await guestCtx.close();
});

test("꺼진(없는) 링크는 안내를 보여 준다", async ({ page }) => {
  await page.goto("/l/AAAAAAAAAAAAAAAAAAAAAA");
  await expect(page.getByText(/링크가 꺼졌거나|찾을 수 없어요/)).toBeVisible();
});
