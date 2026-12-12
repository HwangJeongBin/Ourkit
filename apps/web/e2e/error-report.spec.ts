import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

/**
 * Ourkit에 오류 알리기(사용 기록 설계 7장):
 * 검사 안내·미리보기 오류 배너에서 한 번 눌러 보내고, 세 번째 고치기 복사 때 코드를 보내 달라고 한 번 묻고,
 * 운영자가 고쳤다고 표시하면(mod fixed) 다음 방문 때 홈에서 한 번 알려 줌.
 */
const ADMIN_DB =
  process.env.E2E_ADMIN_DATABASE_URL ?? "postgres://ourkit:ourkit@localhost:54329/ourkit";
const E2E_DB = ADMIN_DB.replace(/\/[^/]+$/, "/ourkit_e2e");

test("오류 알리기 → 세 번째 복사 때 묻기 → 고치면 홈에서 알림", async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  await devLogin(page, "알림민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await page.getByLabel("어떤 앱을 만들까요?").fill("여행 퀴즈");
  await page.getByRole("button", { name: "AI에게 보낼 부탁 글 복사" }).click();
  await page.getByRole("button", { name: "다음: AI 열기" }).click();

  // ① 검사에서 막힘 → 안내 안의 "Ourkit에 이 오류 알리기"
  const broken =
    '<title>퀴즈</title><button>풀기</button><script>ourkit.ready()</script><script type="application/ourkit-secrets">{"answers":{"문제 1":"제주"}}</script>';
  await page.getByLabel("코드 붙여 넣기").fill(broken);
  const guide = page.getByRole("region", { name: "이렇게 고쳐요" });
  await expect(guide).toContainText("이대로는 올릴 수 없어요");
  await expect(guide).toContainText("지금 코드와 오류 내용이 Ourkit 운영자에게 가요.");
  const sent = page.waitForResponse(
    (r) => r.url().endsWith("/v1/error-reports") && r.request().method() === "POST",
  );
  await guide.getByRole("button", { name: "Ourkit에 이 오류 알리기" }).click();
  const res = await sent;
  expect(res.status()).toBe(201);
  const body = res.request().postDataJSON();
  expect(body).toMatchObject({
    where: "check",
    issues: expect.arrayContaining(["secrets_bad"]),
    idea: "여행 퀴즈",
    html: broken,
    platform: "web",
  });
  const { id } = (await res.json()) as { id: string };
  await expect(guide.getByTestId("error-reported")).toHaveText(
    /Ourkit에 보냈어요 · 고치면 알려 드릴게요/,
  );
  await page.screenshot({ path: "test-results/error-report-check.png", fullPage: true });

  // ② 고쳐 달라는 글을 세 번째 복사하면 한 번만 묻기
  const ask = page.getByRole("region", { name: "잘 안 되나요?" });
  const copy = guide.getByRole("button", { name: /고쳐 달라는 글 복사|다시 복사/ });
  await copy.click();
  await copy.click();
  await expect(ask).toHaveCount(0);
  await copy.click();
  await expect(ask).toContainText("잘 안 되나요? 코드를 보내 주시면 저희가 볼게요");
  await page.screenshot({ path: "test-results/error-report-ask.png", fullPage: true });
  await ask.getByRole("button", { name: "괜찮아요" }).click();
  await expect(ask).toHaveCount(0);
  await copy.click();
  await expect(ask).toHaveCount(0);

  // ③ 미리보기에서 실행 오류 → 어두운 배너 안의 알리기
  await page
    .getByLabel("코드 붙여 넣기")
    .fill("<title>퀴즈</title><button>풀기</button><script>ourkit.ready(); nope.go();</script>");
  await page.getByRole("button", { name: "미리보기" }).click();
  const banner = page.getByRole("alert").filter({ hasText: "문제가 생겼어요" });
  await expect(banner).toBeVisible();
  const sent2 = page.waitForResponse(
    (r) => r.url().endsWith("/v1/error-reports") && r.request().method() === "POST",
  );
  await banner.getByRole("button", { name: "Ourkit에 이 오류 알리기" }).click();
  const res2 = await sent2;
  expect(res2.status()).toBe(201);
  expect(res2.request().postDataJSON()).toMatchObject({
    where: "preview",
    errors: [expect.objectContaining({ message: expect.stringContaining("nope") })],
  });
  await expect(banner.getByTestId("error-reported")).toBeVisible();
  await page.screenshot({ path: "test-results/error-report-preview.png" });
  await page.getByRole("button", { name: "미리보기 닫기" }).click();

  // ④ 운영자가 고쳤다고 표시 → 홈에서 한 번 알림
  execSync(`pnpm --filter @ourkit/api run mod -- fixed ${id} 비밀 블록 안내를 고쳤어요`, {
    env: { ...process.env, DATABASE_URL: E2E_DB },
    stdio: "pipe",
  });
  await page.goto("/");
  const fixed = page.getByRole("region", { name: "보내 주신 오류를 고쳤어요" });
  await expect(fixed).toContainText("올리기 전 검사에서 보내 주신 오류예요");
  await expect(fixed).toContainText("비밀 블록 안내를 고쳤어요");
  await page.screenshot({ path: "test-results/error-report-fixed.png", fullPage: true });
  await fixed.getByRole("button", { name: "확인" }).click();
  await expect(fixed).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(fixed).toHaveCount(0);
  await ctx.close();
});
