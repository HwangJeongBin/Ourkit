import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 의견 보내기·템플릿 요청(4+1, 360px):
 * 템플릿 목록 맨 아래 "원하는 템플릿이 없나요?" → 템플릿 요청이 골라진 채 열림 → 보내면 공간 종류와 함께 감
 * → 돌아가기는 템플릿 목록으로. 내 정보에서도 들어감. 운영자가 답하면(mod reply) 홈에서 한 번 보여 줌.
 */
const ADMIN_DB =
  process.env.E2E_ADMIN_DATABASE_URL ?? "postgres://ourkit:ourkit@localhost:54329/ourkit";
const E2E_DB = ADMIN_DB.replace(/\/[^/]+$/, "/ourkit_e2e");

test("템플릿 요청 → 의견 보내기 → 답이 오면 홈에서 한 번", async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await devLogin(page, "의견민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  const spaceUrl = new URL(page.url()).pathname;
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();

  // ① 템플릿 목록 맨 아래에서 요청
  await page.getByRole("link", { name: /원하는 템플릿이 없나요/ }).click();
  await expect(page.getByRole("radio", { name: "원하는 템플릿" })).toBeChecked();
  const send = page.getByRole("button", { name: "보내기", exact: true });
  await expect(send).toBeDisabled();
  await page.getByLabel("보낼 글").fill("친구들과 여행 경비 나누기");
  await expect(page.getByText("14/1000")).toBeVisible();
  await shot(page, "f01-request");
  const posted = page.waitForResponse(
    (r) => r.url().endsWith("/v1/feedback") && r.request().method() === "POST",
  );
  await send.click();
  const res = await posted;
  expect(res.status()).toBe(201);
  expect(res.request().postDataJSON()).toMatchObject({
    kind: "template",
    text: "친구들과 여행 경비 나누기",
    spaceKind: "friends",
    from: "templates",
  });
  const id = (await res.json()).id as string;
  await expect(page.getByText("보냈어요. 고마워요!")).toBeVisible();
  await page.getByRole("link", { name: "돌아가기" }).click();
  await expect(page).toHaveURL(new RegExp(`${spaceUrl}/new$`));

  // ② 내 정보에서 다른 종류로
  await page.goto("/me");
  await page.getByRole("link", { name: /의견 보내기/ }).click();
  await expect(page.getByRole("radio", { name: "있으면 좋겠어요" })).toBeChecked();
  await page.getByText("불편해요", { exact: true }).click();
  await page.getByLabel("보낼 글").fill("글씨가 조금 작아요");
  const posted2 = page.waitForResponse(
    (r) => r.url().endsWith("/v1/feedback") && r.request().method() === "POST",
  );
  await send.click();
  expect((await posted2).request().postDataJSON()).toMatchObject({ kind: "bad", from: "account" });
  await expect(page.getByText("보냈어요. 고마워요!")).toBeVisible();

  // ③ 아직 답이 없으면 홈에 아무것도 없음 → 운영자가 답하면 한 번 보임
  const reply = page.getByRole("region", { name: "보내 주신 의견에 답이 왔어요" });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(reply).toHaveCount(0);
  execSync(
    `pnpm --filter @ourkit/api run mod -- reply ${id} 다음 주에 여행 경비 템플릿을 넣을게요`,
    {
      env: { ...process.env, DATABASE_URL: E2E_DB },
      stdio: "pipe",
    },
  );
  await page.reload();
  await expect(reply).toContainText("원하는 템플릿 · “친구들과 여행 경비 나누기”");
  await expect(reply).toContainText("다음 주에 여행 경비 템플릿을 넣을게요");
  await shot(page, "f02-reply");
  await reply.getByRole("button", { name: "확인" }).click();
  await expect(reply).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(reply).toHaveCount(0);
  await ctx.close();
});
