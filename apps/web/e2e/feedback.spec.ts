import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { devLogin, openTemplate, shot } from "./helpers";

/**
 * 의견 보내기·템플릿 요청(4+1, 360px):
 * 새 앱 만들기 맨 아래 "원하는 앱이 없나요?" → 템플릿 요청이 골라진 채 열림 → 보내면 공간 종류와 함께 감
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

  // ① 새 앱 만들기 맨 아래에서 요청
  await page.getByRole("link", { name: /원하는 앱이 없나요/ }).click();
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

test("템플릿 고쳐 주세요: 앱 메뉴·스토어 앱 소개에서 템플릿이 정해진 채 보내고, 운영자는 템플릿별로 봄", async ({
  browser,
}) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await ctx.newPage();
  await devLogin(page, "고쳐민지");
  await openTemplate(page, /장보기 리스트/);
  await page.getByLabel("제목", { exact: true }).fill("우리 장보기");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "뒤로" }).click();
  const spaceUrl = page.url();

  // ① 공간 앱 목록의 ⋯ 메뉴
  await page.getByRole("button", { name: "우리 장보기 메뉴" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("link", { name: /템플릿 고쳐 주세요/ })
    .click();
  await expect(page).toHaveURL(/\/me\/feedback\?type=fix&template=[a-z0-9-]+&from=app&space=/);
  await expect(page.getByText("템플릿 고쳐 주세요", { exact: true })).toBeVisible();
  // 종류 고르기 없이 고칠 템플릿이 보임
  await expect(page.getByLabel("고칠 템플릿")).toContainText("장보기 리스트");
  await expect(page.getByRole("radio")).toHaveCount(0);
  await page.getByLabel("보낼 글").fill("항목마다 수량을 적고 싶어요");
  await shot(page, "f03-fix");
  const send = page.getByRole("button", { name: "보내기", exact: true });
  const posted = page.waitForResponse(
    (r) => r.url().endsWith("/v1/feedback") && r.request().method() === "POST",
  );
  await send.click();
  const res = await posted;
  expect(res.status()).toBe(201);
  const sent = res.request().postDataJSON();
  expect(sent).toMatchObject({ kind: "fix", from: "app", text: "항목마다 수량을 적고 싶어요" });
  const templateId = sent.templateId as string;
  expect(templateId).toMatch(/^[a-z0-9-]+$/);
  await page.getByRole("link", { name: "돌아가기" }).click();
  await expect(page).toHaveURL(spaceUrl);

  // ② 스토어 앱 소개 맨 아래
  await page.goto(`/store/${templateId}`);
  await page.getByRole("link", { name: /이 템플릿, 이렇게 고쳐 주세요/ }).click();
  await expect(page.getByLabel("고칠 템플릿")).toContainText("장보기 리스트");
  await page.getByLabel("보낼 글").fill("카테고리별로 묶어 주세요");
  const posted2 = page.waitForResponse(
    (r) => r.url().endsWith("/v1/feedback") && r.request().method() === "POST",
  );
  await send.click();
  expect((await posted2).request().postDataJSON()).toMatchObject({
    kind: "fix",
    from: "store",
    templateId,
  });
  await page.getByRole("link", { name: "돌아가기" }).click();
  await expect(page).toHaveURL(new RegExp(`/store/${templateId}$`));

  // ③ 운영자: 템플릿별 수와 그 템플릿 요청 모아 보기
  const mod = (args: string) =>
    execSync(`pnpm --filter @ourkit/api run mod -- ${args}`, {
      env: { ...process.env, DATABASE_URL: E2E_DB },
      stdio: "pipe",
    }).toString();
  expect(mod("feedback tpl")).toMatch(
    new RegExp(`\\d+개 \\(답 안 함 \\d+\\)\\s+\\S+ 장보기 리스트\\s+${templateId}`),
  );
  const list = mod(`feedback tpl ${templateId}`);
  expect(list).toContain("항목마다 수량을 적고 싶어요");
  expect(list).toContain("카테고리별로 묶어 주세요");
  await ctx.close();
});
