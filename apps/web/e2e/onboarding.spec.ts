import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, shot } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

/**
 * 처음 온 사람의 홈(2026-12-13): 공간이 없으면 '누구와 쓸까요?' 4개 중 하나만 고르면
 * 이름을 묻지 않고 공간이 생기고 그 종류의 템플릿 고르기로 감.
 */
test("처음 온 사람은 누구와 쓸지 고르면 바로 공간이 생기고 템플릿을 봄", async ({ page }) => {
  await devLogin(page, "처음민지", { space: false });
  await expect(page.getByRole("heading", { name: "누구와 쓸까요?" })).toBeVisible();
  for (const kind of [/커플/, /친구·모임/, /가족/, /누구나/]) {
    await expect(page.getByRole("button", { name: kind })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "새 공간 만들기" })).toHaveCount(0);
  await shot(page, "onboarding-pick");

  await page.getByRole("button", { name: /커플/ }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}\/new$/);
  await expect(page.getByRole("heading", { name: "커플 템플릿" })).toBeVisible();
  const spaceUrl = page.url().replace(/\/new$/, "");

  // 아직 혼자인 공간: 앱이 없을 때는 초대를 권하지 않음
  await page.goto(spaceUrl);
  await expect(page.getByRole("heading", { name: /공간 종류\s*커플/ })).toBeVisible();
  await expect(page.getByText("이제 함께 쓸 사람을 불러 보세요")).toHaveCount(0);

  // 첫 앱을 만들면 초대를 권함
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /나에 대해 답해줘/ }).click();
  await page.getByLabel("제목", { exact: true }).fill("우리 첫 질문");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await page.goto(spaceUrl);
  await expect(page.getByText("이제 함께 쓸 사람을 불러 보세요")).toBeVisible();
  await expect(page.getByRole("button", { name: "초대 링크 만들기" })).toBeVisible();
  await shot(page, "onboarding-invite-nudge");

  // 홈은 이제 평소 목록. 이름은 기본 이름 '우리 둘'
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "함께 쓰는 공간" })
      .getByRole("link", { name: /우리 둘.*커플/ }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "누구와 쓸까요?" })).toHaveCount(0);
});

/** 공개 공간 링크에 참여한 손님이 '나도 만들기'로 가입하면 온보딩을 봄 */
test("공개 링크에서 나도 만들기로 가입하면 누구와 쓸지 고름", async ({
  page,
  browser,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await devLogin(page, "공개주인", { space: false });
  await page.getByRole("button", { name: /누구나/ }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}\/new$/);
  const spaceUrl = page.url().replace(/\/new$/, "");
  await page.getByRole("link", { name: /나에 대해 답해줘/ }).click();
  await page.getByLabel("제목", { exact: true }).fill("내 첫인상 알려줘");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);

  await page.goto(spaceUrl);
  // 공개 공간 기본 이름은 만든 사람 이름을 붙임
  await expect(page.getByText("공개주인의 공간").first()).toBeVisible();
  await page
    .getByTestId("public-link-row")
    .getByRole("button", { name: /링크 복사/ })
    .click();
  const linkUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(linkUrl).toMatch(/\/l\/[A-Za-z0-9_-]{22}$/);

  const { ctx, page: guest } = await joinAsGuest(browser, linkUrl, "손님");
  await guest.getByRole("link", { name: /Ourkit으로 나도 만들기/ }).click();
  await guest.getByLabel("개발용 이름").fill("손님에서회원");
  await guest.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(guest.getByRole("heading", { name: "누구와 쓸까요?" })).toBeVisible();
  await ctx.close();
});

/** 초대 링크로 가입한 사람은 이미 공간이 있어 온보딩 없이 그 공간을 봄 */
test("초대로 가입한 사람은 온보딩 없이 초대받은 공간을 봄", async ({ page, browser }) => {
  await devLogin(page, "초대주인");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await page.getByTestId("invite-url").textContent())?.trim() ?? "";
  expect(invite).toContain("/i/");

  const ctx = await browser.newContext();
  const friend = await ctx.newPage();
  await friend.goto(invite);
  await friend.getByLabel("개발용 이름").fill("초대받은준호");
  await friend.getByRole("button", { name: "로그인", exact: true }).click();
  await friend.getByRole("button", { name: "함께하기" }).click();
  await expect(friend).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await friend.goto("/");
  await expect(friend.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(friend.getByRole("link", { name: /내 공간/ })).toBeVisible();
  await expect(friend.getByRole("heading", { name: "누구와 쓸까요?" })).toHaveCount(0);
  await ctx.close();
});
