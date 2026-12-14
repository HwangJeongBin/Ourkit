import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 개인정보처리방침(4-6, 360px): 로그인 없이 /privacy 로 열리고, Play 의 계정 삭제 URL(/privacy#delete)은
 * 탈퇴 안내 위치로 바로 감. 로그인 화면과 내 정보에서 들어갈 수 있음.
 */
test("개인정보처리방침은 로그인 없이 열리고 #delete 는 탈퇴 안내로 감", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();

  await page.goto("/privacy#delete");
  const del = page.getByRole("heading", { name: "4. 계정과 정보 지우기" });
  await expect(del).toBeInViewport();
  await expect(page.getByText("내 정보 > 회원 탈퇴")).toBeVisible();
  await shot(page, "privacy-delete");
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, "privacy-top");
  await expect(page.getByRole("link", { name: "ourkit.app@gmail.com" })).toHaveAttribute(
    "href",
    "mailto:ourkit.app@gmail.com",
  );

  // 로그인 화면에서 들어가기
  await page.goto("/login");
  await page.getByRole("link", { name: "개인정보처리방침" }).click();
  await expect(page.getByRole("heading", { name: "1. 받는 정보와 쓰는 곳" })).toBeVisible();

  // 내 정보에서 들어가기
  await devLogin(page, "방침보기");
  await page.goto("/me");
  await page.getByRole("link", { name: "개인정보처리방침" }).click();
  await expect(page).toHaveURL(/\/privacy$/);
  await ctx.close();
});

/** 스토어 심사용 로그인: 바구니를 5번 누르면 코드 칸이 나오고, 맞는 코드면 심사 계정으로 들어감 */
test("심사용 로그인은 숨어 있다가 코드로 들어감", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("심사용 코드")).toHaveCount(0);
  for (let i = 0; i < 5; i++) await page.getByTestId("login-logo").click();
  await page.getByLabel("심사용 코드").fill("틀린 코드");
  await page.getByRole("button", { name: "로그인" }).last().click();
  await expect(page.getByText("코드가 맞지 않아요.")).toBeVisible();
  // apps/api/scripts/e2e-server.ts 의 테스트 전용 값
  await page.getByLabel("심사용 코드").fill("e2e-review-code-0123456789abcdef");
  await page.getByRole("button", { name: "로그인" }).last().click();
  // 심사 계정도 처음엔 공간이 없어 온보딩을 봄
  await expect(page.getByRole("heading", { name: "누구와 쓸까요?" })).toBeVisible();
});

/**
 * 생년월일(결정 2026-12-14): 로그인한 뒤 생년월일이 없으면 다른 화면보다 먼저 묻고, 한 번 넣으면 끝.
 * 만 18세 미만이면 AI 링크는 ChatGPT 만, 성인이면 Claude 도. 만 14세 미만이면 계정을 지우고 이 기기를 막음.
 */
async function devLoginWithoutBirthDate(page: import("@playwright/test").Page, name: string) {
  const apiOrigin = test.info().config.metadata.apiOrigin as string;
  await page.goto("/login");
  const status = await page.evaluate(
    async ([origin, n]) => {
      const r = await fetch(`${origin}/v1/auth/dev-login`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: n, birthDate: null }),
      });
      return r.status;
    },
    [apiOrigin, name] as const,
  );
  expect(status).toBe(200);
  await page.goto("/");
}

async function enterBirthDate(
  page: import("@playwright/test").Page,
  y: number,
  m: number,
  d: number,
) {
  await page.getByLabel("태어난 해").selectOption(String(y));
  await page.getByLabel("태어난 달").selectOption(String(m));
  await page.getByLabel("태어난 날").selectOption(String(d));
  await page.getByRole("button", { name: "동의하고 시작하기" }).click();
}

test("로그인 화면에는 나이 체크 칸이 없음", async ({ page }) => {
  await page.goto("/login");
  await expect(page.getByLabel("만 14세 이상이에요")).toHaveCount(0);
  await expect(
    page
      .getByRole("button", { name: "카카오로 시작하기" })
      .or(page.getByRole("link", { name: "카카오로 시작하기" })),
  ).toBeEnabled();
});

test("생년월일을 먼저 묻고, 만 18세 미만이면 ChatGPT 만 보임", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await devLoginWithoutBirthDate(page, "생일십대");
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();
  // 몇 살부터인지 미리 알리지 않음
  await expect(page.getByText(/만 1[48]세/)).toHaveCount(0);
  await shot(page, "birth-date");
  // 다른 주소로 가도 생년월일부터
  await page.goto("/me");
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toBeVisible();

  const year = new Date().getFullYear() - 16;
  await enterBirthDate(page, year, 1, 1);
  await expect(page.getByRole("heading", { name: "생년월일을 알려 주세요" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "개인정보처리방침" })).toBeVisible(); // 내 정보 화면

  // AI 로 만들기: ChatGPT 만, 보호자 허락 안내
  const apiOrigin = test.info().config.metadata.apiOrigin as string;
  const spaceId = await page.evaluate(async (origin) => {
    const r = await fetch(`${origin}/v1/spaces`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "내 공간", kind: "friends" }),
    });
    return ((await r.json()) as { id: string }).id;
  }, apiOrigin);
  await page.goto(`/s/${spaceId}/ai`);
  await expect(page.getByRole("link", { name: /ChatGPT 열기/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Claude 열기/ })).toHaveCount(0);
  await expect(page.getByText("보호자 허락을 받고", { exact: false }).first()).toBeVisible();
  await ctx.close();
});

test("성인은 ChatGPT·Claude 둘 다 보임", async ({ page }) => {
  await devLogin(page, "생일성인");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  const spaceUrl = page.url();
  await page.goto(`${spaceUrl.replace(/\/$/, "")}/ai`);
  await expect(page.getByRole("link", { name: /Claude 열기/ })).toBeVisible();
  await expect(page.getByText("보호자 허락을 받고", { exact: false })).toHaveCount(0);
});

test("만 14세 미만이면 가입되지 않고, 이 기기에서는 다시 넣지 못함", async ({ page }) => {
  await devLoginWithoutBirthDate(page, "생일어린이");
  const year = new Date().getFullYear() - 10;
  await enterBirthDate(page, year, 1, 1);
  await expect(page.getByRole("heading", { name: "Ourkit 에 가입할 수 없어요" })).toBeVisible();
  // 가입 대신 링크로 참여하는 길을 알려 줌
  await expect(
    page.getByRole("region", { name: "가입하지 않아도 함께 쓸 수 있어요" }),
  ).toContainText("앱 링크를 보내 달라고");
  await shot(page, "under-14");
  await page.getByRole("button", { name: "확인" }).click();
  await expect(page.getByRole("button", { name: "로그인", exact: true })).toBeVisible();

  // 같은 기기에서 다른 계정(생년월일 없음)으로 들어와도 막힘
  await devLoginWithoutBirthDate(page, "생일어린이2");
  await expect(page.getByRole("heading", { name: "Ourkit 에 가입할 수 없어요" })).toBeVisible();
  await expect(page.getByLabel("태어난 해")).toHaveCount(0);
});
