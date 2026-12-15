import { expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, pickTemplate, shot } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

/** 공간 종류(7-2): 홈 두 묶음, "누구와 쓰나요?", 종류에 맞는 템플릿, 공개 공간은 멤버 전용 템플릿 숨김 */
test("공간 종류를 골라 만들고, 종류에 맞는 템플릿을 먼저 봄", async ({ page }) => {
  await devLogin(page, "종류민지");
  // 로그인 도우미가 만든 공간(친구·모임)은 함께 쓰는 공간 묶음에
  const groups = page.getByRole("region", { name: "함께 쓰는 공간" });
  await expect(groups.getByRole("link", { name: /내 공간.*친구·모임/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "공개 공간" })).toContainText("링크 하나로");
  await shot(page, "space-kinds-home");

  // 커플 공간 만들기: 종류를 고르기 전에는 만들 수 없음
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  await page.getByLabel("새 공간 이름").fill("우리 둘");
  await expect(page.getByRole("button", { name: "만들기", exact: true })).toBeDisabled();
  await page.getByRole("group").getByText("커플", { exact: true }).click();
  await shot(page, "space-kinds-new");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId("space-kind")).toHaveText("커플 공간");

  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await expect(page.getByText("새 앱 만들기", { exact: true })).toBeVisible();
  // 새 앱 만들기: AI 카드 + 커플에 어울리는 앱 몇 개 + 스토어에서 더 보기(결정 2026-12-14)
  const picks = page.getByRole("region", { name: "커플에 어울리는 앱" });
  await expect(picks.locator('a[href*="/new/"]')).toHaveCount(4);
  await expect(picks.getByRole("link", { name: /장보기 리스트/ })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /AI로 만들기/ })).toBeVisible();
  // 정렬: 스토어와 같이 인기순이 기본, 바꾸면 주소에 남음
  const sorts = picks.getByRole("list", { name: "정렬" });
  await expect(sorts.getByRole("button", { name: "인기순" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sorts.getByRole("button", { name: "이름순" }).click();
  await expect(page).toHaveURL(/\/new\?sort=name$/);
  await expect(sorts.getByRole("button", { name: "이름순" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(picks.locator('a[href*="/new/"]')).toHaveCount(4);
  await sorts.getByRole("button", { name: "인기순" }).click();
  await expect(page).toHaveURL(/\/new$/);
  // 스토어에서 더 보기: 기본 스토어와 같은 모습(전체 분류, 머리·오늘의 추천), 하단 탭만 없음
  await page.getByRole("link", { name: "스토어에서 더 보기" }).click();
  await expect(page).toHaveURL(/\/store\?space=[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "전체", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("heading", { name: "스토어", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: /오늘의 추천/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /오늘의 질문/ }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "뒤로" })).toBeVisible();
  // 공간에서 앱을 고르러 온 스토어: 탭은 '내 공간'이 켜짐(결정 2026-12-15)
  await expect(
    page.getByRole("navigation", { name: "주요 메뉴" }).getByRole("link", { name: "내 공간" }),
  ).toHaveAttribute("aria-current", "page");
  await shot(page, "space-kinds-store-from-space");
  await page.goBack();
  await shot(page, "space-kinds-couple-templates");

  // 소유자는 함께 쓰는 공간끼리 종류를 바꿈
  // 종류 바꾸기는 ⚙ 공간 설정 안에
  await page.goBack();
  await page.getByRole("button", { name: "공간 설정" }).click();
  await expect(page.getByRole("heading", { name: /공간 종류\s*커플/ })).toBeVisible();
  await page.getByRole("button", { name: "바꾸기" }).click();
  await expect(page.getByText("누구나", { exact: true })).toHaveCount(0);
  await page.getByRole("group").getByText("가족", { exact: true }).click();
  await expect(page.getByRole("heading", { name: /공간 종류\s*가족/ })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).click();
  await expect(page.getByTestId("space-kind")).toHaveText("가족 공간");

  // 공개 공간: 초대 없음, 링크로 공유할 수 있는 템플릿만
  await page.goto("/");
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  await page.getByText("누구나", { exact: true }).click();
  await page.getByLabel("새 공간 이름").fill("내 질문함");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page.getByText("공개 공간은 초대 없이")).toBeVisible();
  await expect(page.getByRole("button", { name: "초대 링크 만들기" })).toHaveCount(0);
  await page.getByRole("button", { name: "공간 설정" }).click();
  await expect(page.getByRole("heading", { name: /공간 종류\s*누구나/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "바꾸기" })).toHaveCount(0);
  await page.getByRole("button", { name: "닫기" }).click();

  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await expect(page.getByText("링크로 누구나 참여할 수 있는 앱이에요.")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "링크로 누구나 쓰는 앱" }).locator('a[href*="/new/"]'),
  ).toHaveCount(4);
  // 직접 만든 앱도 공개 공간에서 만들 수 있음(4-4)
  await expect(page.getByRole("link", { name: /AI로 만들기/ })).toBeVisible();
  await shot(page, "space-kinds-public-templates");
  // 스토어(이 공간에 넣기)에는 멤버끼리만 쓰는 앱이 없음
  await page.getByRole("link", { name: "스토어에서 더 보기" }).click();
  await page.getByRole("button", { name: "커플", exact: true }).click();
  await expect(page.getByRole("link", { name: /커플 가계부/ })).toBeVisible();
  for (const memberOnly of [/마니또/, /같이 보며 하트/, /기념일 D-day/, /오늘의 질문/]) {
    await expect(page.getByRole("link", { name: memberOnly })).toHaveCount(0);
  }

  // 홈: 두 묶음에 나뉘어 보임
  await page.goto("/");
  await expect(
    page.getByRole("region", { name: "공개 공간" }).getByRole("link", { name: /내 질문함/ }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "함께 쓰는 공간" })
      .getByRole("link", { name: /우리 둘.*가족/ }),
  ).toBeVisible();
});

/** 공개 공간(7-3): 앱을 만들면 링크가 바로 켜지고, 공간 화면에서 참여자 수와 링크 복사를 봄 */
test("공개 공간 앱은 바로 링크로 참여할 수 있음", async ({ page, browser, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await devLogin(page, "공개민지");
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  await page.getByText("누구나", { exact: true }).click();
  await page.getByLabel("새 공간 이름").fill("내 질문함");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  const spaceUrl = page.url();

  await page.goto(spaceUrl);
  await pickTemplate(page, /나에 대해 답해줘/);
  await page.getByLabel("제목", { exact: true }).fill("내 첫인상 알려줘");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);

  await page.goto(spaceUrl);
  // 기본은 그리드: 스토어 카드처럼 템플릿 첫 화면이 보임(결정 2026-12-14)
  await expect(page.getByRole("radio", { name: "그리드로 보기" })).toBeChecked();
  const row = page.getByTestId("public-link-row");
  await expect(row).toContainText("0명 참여");
  await expect(row.locator('img[src^="/thumbs/about-me.jpg"]')).toHaveCount(1);
  await row.getByRole("button", { name: /링크 복사/ }).click();
  await expect(page.getByText("링크를 복사했어요")).toBeVisible();
  const linkUrl = await page.evaluate(() => navigator.clipboard.readText());
  expect(linkUrl).toMatch(/\/l\/[A-Za-z0-9_-]{22}$/);
  await shot(page, "space-kinds-public-space-grid");

  // 보기 방식: 행으로 바꾸면 이 기기에서 다음에도 행
  await page.getByRole("radio", { name: "행으로 보기" }).check();
  await expect(page.getByTestId("public-link-row")).toContainText("링크 열림 · 0명 참여");
  await shot(page, "space-kinds-public-space");
  await page.reload();
  await expect(page.getByRole("radio", { name: "행으로 보기" })).toBeChecked();

  // 비회원이 참여하면 참여자 수가 늘어남
  const { ctx } = await joinAsGuest(browser, linkUrl, "손님");
  await page.reload();
  await expect(page.getByTestId("public-link-row")).toContainText("1명 참여");
  await ctx.close();

  // 공개 페이지(7-4): 만들면 주소가 생기고, 로그인 없이 앱을 골라 참여
  await page.getByRole("button", { name: "공개 페이지 만들기" }).click();
  const pageUrl = (await page.getByTestId("page-url").textContent())?.trim() ?? "";
  expect(pageUrl).toMatch(/\/p\/[A-Za-z0-9_-]{22}$/);
  await shot(page, "space-kinds-public-page-on");
  const visitorCtx = await browser.newContext();
  const visitor = await visitorCtx.newPage();
  await visitor.goto(pageUrl);
  await expect(visitor.getByRole("heading", { name: "내 질문함" })).toBeVisible();
  await shot(visitor, "space-kinds-public-page");
  await visitor.getByRole("link", { name: /내 첫인상 알려줘/ }).click();
  await expect(visitor).toHaveURL(/\/l\/[A-Za-z0-9_-]{22}$/);
  await expect(visitor.getByLabel("닉네임")).toBeVisible();

  // 끄면 열리지 않음
  await page.getByRole("button", { name: "끄기" }).click();
  await page.getByRole("button", { name: "끄기" }).last().click();
  await expect(page.getByRole("button", { name: "공개 페이지 만들기" })).toBeVisible();
  await visitor.goto(pageUrl);
  await expect(visitor.getByText("이 페이지는 열 수 없어요")).toBeVisible();
  await visitorCtx.close();
});

/** 4-4: 공개 공간에서 직접 만든 앱 → 링크가 켜진 채 올라가고, 손님에게 "사용자가 만든 앱"으로 보임 */
test("공개 공간의 직접 만든 앱은 링크로 쓰고 사용자가 만든 앱으로 표시됨", async ({
  page,
  browser,
}) => {
  await devLogin(page, "공개지민");
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  await page.getByText("누구나", { exact: true }).click();
  await page.getByLabel("새 공간 이름").fill("내 실험실");
  await page.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await page
    .getByLabel("코드 붙여 넣기")
    .fill(
      "<!doctype html><html><head><title>내 방명록</title></head><body><h1>방명록이에요</h1></body></html>",
    );
  await expect(page.getByRole("list", { name: "올리기 전 검사" })).toContainText("올릴 수 있어요");
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);

  // 공개 공간이라 링크가 이미 켜져 있음
  await page.getByRole("link", { name: "공유" }).click();
  const url = (await page.getByTestId("share-url").textContent())?.trim() ?? "";
  expect(url).toMatch(/\/l\/[A-Za-z0-9_-]{22}$/);

  const guest = await browser.newContext();
  const g = await guest.newPage();
  await g.goto(url);
  await expect(g.getByTestId("user-made-badge")).toBeVisible();
  await g.getByLabel("닉네임").fill("손님");
  await g.getByRole("button", { name: "참여하기" }).click();
  await expect(g.getByText("손님(으)로 참여 중")).toBeVisible();
  await expect(g.getByTestId("user-made-badge")).toBeVisible();
  const run = g.frameLocator('iframe[title="내 방명록"]');
  await expect(run.getByRole("heading", { name: "방명록이에요" })).toBeVisible();
  await shot(g, "space-kinds-public-user-app");
  await guest.close();
});
