import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

/**
 * 스토어 1단계(결정 2026-12-14): 로그인 없이 구경, 분류(전체·커플·친구·모임·가족·기타),
 * 앱 소개, 가져오기는 로그인 → 공간 고르기 → 그 공간의 만들기 화면.
 */
test("로그인 없이 스토어를 구경하고, 가져오려면 로그인", async ({ page }) => {
  await page.goto("/store");
  await expect(page.getByRole("heading", { name: "스토어", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "오늘의 추천" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "모든 앱" })).toBeVisible();
  const chips = page.getByRole("list", { name: "분류" });
  for (const c of ["전체", "게임", "커플", "친구·모임", "가족", "기타"]) {
    await expect(chips.getByRole("button", { name: c, exact: true })).toBeVisible();
  }
  await expect(chips.getByRole("button", { name: "전체", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // 로그인 전에는 하단 탭도, 요청 카드도 없음
  await expect(page.getByText("원하는 앱이 없나요?")).toHaveCount(0);
  await shot(page, "store-all");

  // 분류 칩: 주소에 남고, 그 분류 앱만
  await chips.getByRole("button", { name: "기타", exact: true }).click();
  await expect(page).toHaveURL(/\/store\?cat=all$/);
  await expect(page.getByRole("link", { name: /저녁 메뉴 정하기/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /오늘의 질문/ })).toHaveCount(0);
  // 게임 칩(결정 2026-12-15): 분류와 상관없이 게임만, 룰렛·사다리 같은 뽑기 도구는 빠짐
  await chips.getByRole("button", { name: "게임", exact: true }).click();
  await expect(page).toHaveURL(/\/store\?cat=game$/);
  const games = page.getByRole("region", { name: "게임 앱" });
  await expect(games.getByRole("link", { name: /반응속도 테스트/ })).toBeVisible();
  await expect(games.getByRole("link", { name: /밸런스 게임/ })).toBeVisible();
  await expect(games.getByRole("link", { name: /텔레파시/ })).toBeVisible();
  await expect(games.getByRole("link", { name: /룰렛 돌리기/ })).toHaveCount(0);
  await expect(games.getByRole("link", { name: /사다리 타기/ })).toHaveCount(0);
  await expect(games.getByRole("link", { name: /손가락 고르기/ })).toHaveCount(0);
  await shot(page, "store-game");
  await chips.getByRole("button", { name: "커플", exact: true }).click();
  await expect(page).toHaveURL(/\/store\?cat=couple$/);
  await expect(page.getByRole("heading", { name: "커플 앱" })).toBeVisible();
  await shot(page, "store-couple");

  // 정렬: 인기순이 기본, 최신순·이름순은 주소에 남음
  const sorts = page.getByRole("list", { name: "정렬" });
  await expect(sorts.getByRole("button", { name: "인기순" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await sorts.getByRole("button", { name: "이름순" }).click();
  await expect(page).toHaveURL(/\/store\?cat=couple&sort=name$/);
  const grid = page.getByRole("region", { name: "커플 앱" });
  await expect(grid.getByRole("link").first()).toContainText("같이 보며 하트");
  await sorts.getByRole("button", { name: "최신순" }).click();
  await expect(page).toHaveURL(/\/store\?cat=couple&sort=new$/);
  await expect(sorts.getByRole("button", { name: "최신순" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // 앱 소개
  await page.getByRole("link", { name: /오늘의 질문/ }).click();
  await expect(page).toHaveURL(/\/store\/couple-questions$/);
  await expect(page.getByRole("heading", { name: "오늘의 질문", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "이런 앱이에요" })).toBeVisible();
  // 첫 화면 썸네일(정적 파일)이 실제로 불러와짐
  await expect
    .poll(() =>
      page
        .locator('figure img[src^="/thumbs/couple-questions.jpg"]')
        .evaluate((el) => (el as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  await shot(page, "store-item");

  // 비슷한 앱: 같은 분류(커플) 인기순이 먼저, 4개. 누르면 그 앱 소개로
  const similar = page.getByRole("region", { name: "비슷한 앱" });
  await expect(similar.getByRole("link")).toHaveCount(4);
  await expect(similar.getByRole("link").first()).toContainText("커플");
  // 어느 앱이 먼저인지는 쓰인 수(앞 테스트들)에 따라 달라져요
  const next = similar.getByRole("link").first();
  const nextName = (await next.locator("span.font-bold").textContent()) ?? "";
  await next.click();
  await expect(page).toHaveURL(/\/store\/(?!couple-questions)[a-z0-9-]+$/);
  await expect(page.getByRole("heading", { name: nextName, level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: "오늘의 질문", level: 1 })).toBeVisible();

  // 가져오기 → 로그인, 로그인하면 이 화면으로 돌아옴
  await page.getByRole("button", { name: "공간에 가져오기" }).click();
  await expect(page).toHaveURL(/\/login\?next=/);
  await page.getByLabel("개발용 이름").fill("스토어민지");
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(page).toHaveURL(/\/store\/couple-questions$/);
});

test("스토어 탭에서 앱을 골라 내 공간에 가져옴", async ({ page }) => {
  await devLogin(page, "스토어준호");
  await page
    .getByRole("navigation", { name: "주요 메뉴" })
    .getByRole("link", { name: "스토어" })
    .click();
  await expect(page).toHaveURL(/\/store$/);
  await expect(page.getByText("원하는 앱이 없나요?")).toBeVisible();

  // HTML 앱은 미리 써 보기
  await page.goto("/store/dinner-menu");
  await page.getByRole("button", { name: /미리 써 보기/ }).click();
  await expect(page.getByRole("region", { name: "미리보기" }).locator("iframe")).toBeVisible();
  await shot(page, "store-item-preview");
  await page.getByRole("button", { name: "미리보기 닫기" }).click();

  // 공간 고르기 → 그 공간의 만들기 화면
  await page.getByRole("button", { name: "공간에 가져오기" }).click();
  const pick = page.getByRole("alertdialog", { name: "어느 공간에 넣을까요?" });
  await expect(pick).toBeVisible();
  await shot(page, "store-pick-space");
  await pick.getByRole("button", { name: /내 공간/ }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}\/new\/dinner-menu$/);
});
