import { expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

/**
 * 올리기 전 검사에서 막혔을 때, 무엇을 하면 되는지(1·2·3)와 AI에게 보낼 글 복사가 바로 보이는지.
 * 2-8 휴대폰 검증: 비밀 블록 오류가 영어로만 뜨고 할 일이 안 보였음.
 */
test("검사 오류: 할 일 안내 → 복사 → 고친 코드 넣으면 올릴 수 있음", async ({ browser }) => {
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  await devLogin(page, "검사민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  const code = page.getByLabel("코드 붙여 넣기");
  const guide = page.getByRole("region", { name: "이렇게 고쳐요" });
  const upload = page.getByRole("button", { name: "공간에 올리기" });

  // ① 비밀 블록이 규칙과 다름(키에 띄어쓰기) → 쉬운 말 + 고쳐 달라는 글
  const broken =
    '<title>퀴즈</title><button>풀기</button><script>ourkit.ready()</script><script type="application/ourkit-secrets">{"answers":{"문제 1":"제주"}}</script>';
  await code.fill(broken);
  await expect(page.getByText("정답을 숨겨 두는 부분(비밀 블록)에 문제가 있어요.")).toBeVisible();
  await expect(guide).toContainText("이대로는 올릴 수 없어요. 이렇게 고쳐요");
  // 올리기를 눌러도 그냥 멈추지 않고, 왜 안 되는지와 할 일로 데려감
  await upload.click();
  await expect(page.getByText("아직 올릴 수 없어요. 안내대로 코드를 고쳐 주세요")).toBeVisible();
  await expect(guide).toBeInViewport();
  await expect(page).not.toHaveURL(/\/a\//);
  await page.screenshot({ path: "test-results/check-fix-blocked.png", fullPage: true });
  await guide.getByRole("button", { name: "고쳐 달라는 글 복사" }).click();
  await expect(guide.getByRole("button", { name: /복사했어요/ })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("application/ourkit-secrets 블록의 answers.문제 1");
  expect(copied).toContain(broken);
  await expect(guide.getByRole("link", { name: /ChatGPT 열기/ })).toHaveAttribute(
    "href",
    "https://chatgpt.com/",
  );

  // ② 코드 대신 설명 글을 복사해 옴 → 같은 대화창에 보낼 말
  await code.fill("네! 아래처럼 만들면 돼요. 먼저 index.html 파일을 만들고…");
  await expect(page.getByText("앱 코드가 아닌 것 같아요")).toBeVisible();
  await guide.getByRole("button", { name: "AI에게 보낼 말 복사" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "HTML 파일 하나로 된 전체 코드",
  );

  // ③ 고친 코드를 넣으면 안내가 사라지고 올릴 수 있음(빈 정답도 막지 않고 알려만 줌)
  await code.fill(
    '<title>퀴즈</title><button>풀기</button><script>ourkit.ready()</script><script type="application/ourkit-secrets">{"answers":{"q1":"제주","q2":[]}}</script>',
  );
  await expect(page.getByText('정답이 비어 있는 문제가 있어요("q2")')).toBeVisible();
  await expect(guide).toContainText("AI에게 고쳐 달라고 할 수 있어요");
  await upload.click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await ctx.close();
});
