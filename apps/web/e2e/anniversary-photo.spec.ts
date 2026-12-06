import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/** 2×2 빨간 PNG: 부모 화면이 JPEG 로 줄여 올리는지까지 거칩니다. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
  "base64",
);

test("기념일 템플릿: 추억에 사진 올리기 → 다른 멤버도 봄 → 지우기", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  const errors: string[] = [];
  owner.on("pageerror", (e) => errors.push(e.message));
  await devLogin(owner, "민지");
  await owner
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  const spaceUrl = owner.url();
  await owner.getByRole("link", { name: /새 앱 만들기/ }).click();
  await owner.getByRole("link", { name: /기념일 D-day/ }).click();
  await owner.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();
  const run = owner.frameLocator('iframe[title="우리의 기념일"]');

  await run.getByRole("button", { name: "📷 추억 남기기" }).click();
  await run.getByLabel("어떤 날이었나요?").fill("첫 바다");
  await run
    .getByLabel("사진 고르기")
    .setInputFiles({ name: "sea.png", mimeType: "image/png", buffer: PNG });
  await expect(run.getByRole("img", { name: "고른 사진" })).toBeVisible();
  await run.getByRole("button", { name: "남기기", exact: true }).click();
  const pic = run.getByRole("img", { name: "첫 바다" });
  await expect(pic).toBeVisible();
  await expect.poll(() => pic.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  // 크게 보기
  await pic.click();
  await expect(run.getByRole("dialog", { name: "사진" })).toBeVisible();
  await run.getByRole("button", { name: "닫기" }).first().click();
  await shot(owner, "anniv-01-photo");

  // 다른 멤버: 초대로 들어와 같은 사진을 봄(지우기는 쓴 사람·만든 사람만)
  await owner.goto(spaceUrl);
  await owner.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await owner.getByTestId("invite-url").textContent())?.trim() ?? "";
  const memberCtx = await browser.newContext();
  const member = await memberCtx.newPage();
  await devLogin(member, "준호");
  await member.goto(invite);
  await member.getByRole("button", { name: "함께하기" }).click();
  await member.goto(appUrl);
  const mrun = member.frameLocator('iframe[title="우리의 기념일"]');
  const mpic = mrun.getByRole("img", { name: "첫 바다" });
  await expect(mpic).toBeVisible();
  await expect
    .poll(() => mpic.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  await expect(mrun.getByText("민지님이 남김")).toBeVisible();
  await expect(mrun.getByRole("button", { name: "이 추억 지우기" })).toHaveCount(0);

  // 만든 사람이 지우면(확인 창을 거쳐) 사진도 사라짐
  await owner.goto(appUrl);
  await run.getByRole("button", { name: "이 추억 지우기" }).click();
  await expect(run.getByText("사진도 함께 지워져요.")).toBeVisible();
  await run.getByRole("button", { name: "지우기", exact: true }).click();
  await expect(run.getByText("첫 추억을 남겨 보세요 📷")).toBeVisible();
  expect(errors).toEqual([]);

  await ownerCtx.close();
  await memberCtx.close();
});
