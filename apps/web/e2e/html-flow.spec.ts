import { expect, test } from "@playwright/test";
import { devLogin, openTemplate, shot } from "./helpers";

/** AI 가 준 것처럼 코드 블록에 담긴 HTML 앱: 함께 쓰는 메모 + 비밀 정답 */
const APP_HTML = `\`\`\`html
<!doctype html>
<html><head><title>우리 메모</title></head>
<body>
<input id="t" aria-label="메모"><button id="b">남기기</button>
<input id="a" aria-label="정답"><button id="c">확인</button><p id="r"></p>
<ul id="l"></ul>
<script>
const notes = ourkit.collection("notes");
function draw(xs) {
  const ul = document.getElementById("l");
  ul.textContent = "";
  for (const x of xs) {
    const li = document.createElement("li");
    li.textContent = x.author.name + ": " + x.data.text;
    ul.appendChild(li);
  }
}
ourkit.ready().then(async () => { draw(await notes.list()); notes.watch(draw); });
document.getElementById("b").onclick = async () => {
  await notes.add({ text: document.getElementById("t").value });
  draw(await notes.list());
};
document.getElementById("c").onclick = async () => {
  const r = await ourkit.secret.check("q1", document.getElementById("a").value);
  document.getElementById("r").textContent = r.correct ? "정답!" : "땡";
};
</script>
<script type="application/ourkit-secrets">{ "answers": { "q1": ["사과"] } }</script>
</body></html>
\`\`\``;

test("HTML 앱: 붙여 넣기 → 검사 → 미리보기 → 올리기 → 실행 → 다른 멤버에게 보임", async ({
  browser,
}) => {
  const ownerCtx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await owner
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  const spaceUrl = owner.url();
  await owner.getByRole("link", { name: /새 앱 만들기/ }).click();
  await owner.getByRole("link", { name: /AI로 만들기/ }).click();

  // ① 부탁 글 복사 → 복사됐다는 창 → ② AI 열기(따로 칸, 열고 할 일) → ③ 붙여 넣기와 검사
  await owner.getByLabel("어떤 앱을 만들까요?").fill("우리 메모");
  await owner.getByRole("button", { name: "AI에게 보낼 부탁 글 복사" }).click();
  const dialog = owner.getByRole("alertdialog");
  await expect(dialog).toContainText("복사했어요");
  await expect(dialog).toContainText("②에서 AI를 열고");
  expect(await owner.evaluate(() => navigator.clipboard.readText())).toContain(
    "[만들 앱] 우리 메모",
  );
  await dialog.getByRole("button", { name: "다음: AI 열기" }).click();
  await expect(dialog).toBeHidden();
  await expect(owner.getByRole("button", { name: /복사했어요 · 다시 복사/ })).toBeVisible();
  await expect(owner.getByRole("link", { name: /ChatGPT 열기/ })).toHaveAttribute(
    "target",
    "_blank",
  );
  await expect(owner.getByRole("list", { name: "AI가 열리면 이렇게 해요" })).toBeVisible();
  // 설명을 바꾸면 다시 복사해야 함
  await owner.getByLabel("어떤 앱을 만들까요?").fill("우리 메모장");
  await expect(owner.getByText("먼저 ①에서 부탁 글을 복사해 주세요.")).toBeVisible();
  // 코드를 넣기 전에는 올리기 버튼이 떠서 내용을 가리지 않음
  await expect(owner.getByRole("button", { name: "공간에 올리기" })).toHaveCount(0);
  // AI 화면에서 코드를 복사해 왔다고 치고, 버튼 한 번으로 붙여 넣기
  await owner.evaluate((t) => navigator.clipboard.writeText(t), APP_HTML);
  await owner.getByRole("button", { name: "복사한 코드 붙여 넣기" }).click();
  await expect(owner.getByLabel("코드 붙여 넣기")).toHaveValue(APP_HTML);
  const checks = owner.getByRole("list", { name: "올리기 전 검사" });
  await expect(checks).toContainText("올릴 수 있어요");
  await expect(checks).toContainText("비밀 정답 1개를 따로 보관했어요");
  await expect(owner.getByLabel("앱 이름")).toHaveAttribute("placeholder", "우리 메모");
  // 아이콘: 이름(메모)으로 고른 첫 아이콘을 직접 바꿈
  await expect(owner.getByTestId("app-icon-preview")).toHaveText("📝");
  await owner.getByRole("button", { name: "아이콘 🎮" }).click();
  await owner.getByRole("button", { name: "벚꽃 색" }).click();
  await expect(owner.getByTestId("app-icon-preview")).toHaveText("🎮");
  await shot(owner, "h01-make");

  // ③ 미리보기: 운영과 같은 연결 다리(메모리)로 동작, 비밀 정답 확인도 됨
  await owner.getByRole("button", { name: "미리보기" }).click();
  const pv = owner.frameLocator('iframe[title="우리 메모"]');
  await pv.getByLabel("메모").fill("미리보기 메모");
  await pv.getByRole("button", { name: "남기기" }).click();
  await expect(pv.getByText("민지: 미리보기 메모")).toBeVisible();
  await pv.getByLabel("정답").fill(" 사과 ");
  await pv.getByRole("button", { name: "확인" }).click();
  await expect(pv.getByText("정답!")).toBeVisible();
  await shot(owner, "h02-preview");
  await owner.getByRole("button", { name: "공간에 올리기" }).click();

  // 실행: 미리보기에서 한 일은 저장되지 않았고, 새로 남긴 메모는 저장됨
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const run = owner.frameLocator('iframe[title="우리 메모"]');
  await expect(run.getByRole("button", { name: "남기기" })).toBeVisible();
  await expect(run.getByText("미리보기 메모")).toHaveCount(0);
  await run.getByLabel("메모").fill("오늘 저녁은 김치찌개");
  await run.getByRole("button", { name: "남기기" }).click();
  await expect(run.getByText("민지: 오늘 저녁은 김치찌개")).toBeVisible();
  const appUrl = owner.url();

  // 고치기 화면: 비밀 정답이 보이고, 버전이 하나
  await owner.goto(`${appUrl}/edit`);
  await expect(owner.getByLabel("정답 · q1")).toHaveValue("사과");
  await expect(owner.getByText("지금 버전", { exact: true })).toBeVisible();
  await shot(owner, "h03-edit");
  // 고른 아이콘이 저장됐고, 고치기 화면에서 바꿀 수 있음
  await expect(owner.getByRole("button", { name: "아이콘 🎮" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await owner.getByRole("button", { name: "아이콘 🎲" }).click();
  await owner.getByRole("button", { name: "아이콘 저장" }).click();
  await expect(owner.getByText("아이콘을 바꿨어요")).toBeVisible();

  // 다른 멤버: 초대로 들어와 같은 앱에서 메모가 보임
  await owner.goto(spaceUrl);
  await expect(owner.locator("li", { hasText: "우리 메모" })).toContainText("🎲");
  await owner.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await owner.getByTestId("invite-url").textContent())?.trim() ?? "";
  expect(invite).toContain("/i/");

  const memberCtx = await browser.newContext();
  const member = await memberCtx.newPage();
  await devLogin(member, "준호");
  await member.goto(invite);
  await member.getByRole("button", { name: "함께하기" }).click();
  await member.goto(appUrl);
  const mrun = member.frameLocator('iframe[title="우리 메모"]');
  await expect(mrun.getByText("민지: 오늘 저녁은 김치찌개")).toBeVisible();
  await mrun.getByLabel("메모").fill("좋아요");
  await mrun.getByRole("button", { name: "남기기" }).click();
  await expect(mrun.getByText("준호: 좋아요")).toBeVisible();

  // 멤버는 고치기 화면을 쓸 수 없음
  await member.goto(`${appUrl}/edit`);
  await expect(member.getByText("이 앱을 고칠 권한이 없어요")).toBeVisible();

  // 만든 사람에게도 멤버 메모가 보임(watch 또는 다시 열기)
  await owner.goto(appUrl);
  await expect(run.getByText("준호: 좋아요")).toBeVisible();

  await ownerCtx.close();
  await memberCtx.close();
});

test("템플릿 앱의 고치기 화면은 그대로 템플릿 편집기", async ({ page }) => {
  await devLogin(page, "서연");
  await openTemplate(page, /나에 대해 답해줘/);
  await page.getByLabel("제목", { exact: true }).fill("e2e 고치기 확인");
  await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  await page.getByRole("link", { name: "앱 고치기" }).click();
  await expect(page.getByLabel("제목", { exact: true })).toHaveValue("e2e 고치기 확인");
});

test("AI가 파일로 준 코드는 .html 파일에서 불러오기로 넣는다", async ({ page }) => {
  await devLogin(page, "하린");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await expect(page.getByRole("button", { name: /\.html 파일에서 불러오기/ })).toBeVisible();
  await page.getByTestId("html-file").setInputFiles({
    name: "memo.html",
    mimeType: "text/html",
    buffer: Buffer.from("<!doctype html><title>파일 앱</title><p>안녕</p>"),
  });
  await expect(page.getByText("memo.html에서 불러왔어요")).toBeVisible();
  await expect(page.getByLabel("코드 붙여 넣기")).toHaveValue(/<title>파일 앱<\/title>/);
  await expect(page.getByRole("list", { name: "올리기 전 검사" })).toContainText("올릴 수 있어요");
  await shot(page, "h04-file");
  // 직접 고치면 파일 표시는 사라짐
  await page.getByLabel("코드 붙여 넣기").fill("<p>직접</p>");
  await expect(page.getByText("memo.html에서 불러왔어요")).toHaveCount(0);
});
