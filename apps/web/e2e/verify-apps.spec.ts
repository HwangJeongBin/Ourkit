import { readFileSync } from "node:fs";
import { type Browser, type FrameLocator, type Page, expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

/**
 * 2-8 검증 리허설(설계 9장): 무료 AI가 줄 법한 코드로 검증 앱 4개 + 오류 고치기.
 * 실제 검증은 사용자가 휴대폰에서 무료 ChatGPT·Claude로 하고, 이 테스트는 그 전에
 * 저장·다른 멤버에게 보임·나만 보는 앱·오류 고치기가 플랫폼 쪽에서 되는지 미리 봅니다.
 * 코드는 fixtures/verify/*.html — 프롬프트 규칙대로(미리보기용 메모리 대체 포함), 할 일 앱만 프롬프트 없이 localStorage.
 */
const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/verify/${name}.html`, import.meta.url), "utf8");

/** 만든 사람과 초대로 들어온 멤버가 같은 공간에 있는 상태 */
async function twoMembers(browser: Browser, owner: string, member: string) {
  const oc = await browser.newContext({
    viewport: { width: 360, height: 740 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const o = await oc.newPage();
  await devLogin(o, owner);
  await o
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  const spaceUrl = o.url();
  await o.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await o.getByTestId("invite-url").textContent())?.trim() ?? "";
  const mc = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const m = await mc.newPage();
  await devLogin(m, member);
  await m.goto(invite);
  await m.getByRole("button", { name: "함께하기" }).click();
  await expect(m).toHaveURL(/\/s\//);
  const close = async () => {
    await oc.close();
    await mc.close();
  };
  return { o, m, spaceUrl, close };
}

/** AI로 만들기 → 코드 붙여 넣기 → 검사 결과 확인 → 공간에 올리기. 앱 주소를 돌려줌 */
async function upload(
  page: Page,
  spaceUrl: string,
  html: string,
  expectChecks: string[] = [],
  fixable = false,
) {
  await page.goto(spaceUrl);
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  await page.getByLabel("코드 붙여 넣기").fill(`\`\`\`html\n${html}\n\`\`\``);
  const checks = page.getByRole("list", { name: "올리기 전 검사" });
  await expect(checks).toContainText("올릴 수 있어요");
  for (const c of expectChecks) await expect(checks).toContainText(c);
  // 고칠 점이 있을 때만(할 일 앱의 localStorage) AI에게 보낼 글 복사가 보임
  const fix = page.getByRole("button", { name: "고쳐 달라는 글 복사" });
  if (fixable) {
    await fix.click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain("localStorage 대신 window.ourkit 으로 저장");
    expect(copied).toContain("[지금 코드]");
  } else await expect(fix).toHaveCount(0);
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  // 고칠 점(localStorage)이 남았으면 한 번 더 물음: 나만 보는 앱으로 그대로 올림
  if (fixable) {
    const warn = page.getByRole("alertdialog");
    await expect(warn).toContainText("나만 보는 앱");
    await warn.getByRole("button", { name: "그래도 올리기" }).click();
  }
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  return page.url();
}

const frame = (page: Page, title: string): FrameLocator =>
  page.frameLocator(`iframe[title="${title}"]`);

test("검증 앱 1: 밸런스 게임 투표 — 저장·다른 멤버에게 보임", async ({ browser }) => {
  const { o, m, spaceUrl, close } = await twoMembers(browser, "검증1 민지", "검증1 준호");
  const appUrl = await upload(o, spaceUrl, fixture("balance"));
  const run = frame(o, "밸런스 게임 투표");
  await run.getByRole("button", { name: /짜장면/ }).click();
  await expect(run.getByRole("button", { name: /짜장면 100%/ })).toBeVisible();

  await m.goto(appUrl);
  const mrun = frame(m, "밸런스 게임 투표");
  await expect(mrun.getByRole("button", { name: /짜장면 100% \(1표\)/ })).toContainText(
    "검증1 민지",
  );
  await mrun.getByRole("button", { name: /짬뽕/ }).click();
  await expect(mrun.getByRole("button", { name: /짬뽕 50%/ })).toBeVisible();

  await o.reload();
  await expect(run.getByRole("button", { name: /짬뽕 50%/ })).toContainText("검증1 준호");
  // 마음을 바꾸면 표가 옮겨 감(내 기록 고치기)
  await run.getByRole("button", { name: /짬뽕/ }).click();
  await expect(run.getByRole("button", { name: /짬뽕 100% \(2표\)/ })).toBeVisible();
  await close();
});

test("검증 앱 2: 반응속도 점수판 — 작을수록 위", async ({ browser }) => {
  const { o, m, spaceUrl, close } = await twoMembers(browser, "검증2 민지", "검증2 준호");
  const appUrl = await upload(o, spaceUrl, fixture("reaction"));
  const play = async (run: FrameLocator) => {
    await run.locator("#pad").click();
    await expect(run.getByRole("button", { name: "지금 누르세요!" })).toBeVisible({
      timeout: 5000,
    });
    await run.getByRole("button", { name: "지금 누르세요!" }).click();
    await expect(run.locator("#result")).toHaveText(/^\d+ms$/);
  };
  const run = frame(o, "반응속도 게임");
  await play(run);
  await expect(run.locator("#rank li")).toHaveCount(1);

  await m.goto(appUrl);
  const mrun = frame(m, "반응속도 게임");
  await play(mrun);
  await play(mrun);
  await expect(mrun.locator("#rank li")).toHaveCount(2);
  const ms = (await mrun.locator("#rank li").allTextContents()).map((t) =>
    Number(/(\d+)ms/.exec(t)?.[1]),
  );
  expect(ms[0]).toBeLessThanOrEqual(ms[1] ?? 0);
  await close();
});

test("검증 앱 3: 커플 추억 퀴즈 — 정답은 코드에 없고 서버가 채점", async ({ browser }) => {
  const { o, m, spaceUrl, close } = await twoMembers(browser, "검증3 민지", "검증3 준호");
  const appUrl = await upload(o, spaceUrl, fixture("quiz"), ["비밀 정답 3개를 따로 보관했어요"]);
  await m.goto(appUrl);
  const mrun = frame(m, "우리 추억 퀴즈");
  await expect(mrun.getByRole("heading", { name: /우리 추억 퀴즈/ })).toBeVisible();
  // 실행 칸 문서에 정답이 없음
  const doc = m.frames().find((f) => f !== m.mainFrame());
  expect(await doc?.content()).not.toMatch(/강릉|떡볶이|어바웃 타임|ourkit-secrets/);
  await mrun.getByLabel(/처음 여행 간 곳/).fill(" 강릉 ");
  await mrun.getByLabel(/좋아하는 간식/).fill("떡볶이");
  await mrun.getByLabel(/처음 본 영화/).fill("인터스텔라");
  await mrun.getByRole("button", { name: "채점하기" }).click();
  await expect(mrun.getByText("3문제 중 2문제 맞혔어요!")).toBeVisible();
  await expect(mrun.locator("#rank")).toContainText("검증3 준호 - 2점");

  await o.goto(appUrl);
  await expect(frame(o, "우리 추억 퀴즈").locator("#rank")).toContainText("검증3 준호 - 2점");
  await close();
});

test("검증 앱 4: 프롬프트 없이 만든 할 일 앱(localStorage) — 나만 보는 앱", async ({ browser }) => {
  const { o, m, spaceUrl, close } = await twoMembers(browser, "검증4 민지", "검증4 준호");
  const appUrl = await upload(
    o,
    spaceUrl,
    fixture("todo"),
    ["나만 보는 앱이에요. 내가 적은 내용은 나에게만 보이고, 함께 쓰는 사람들과 나눠 보지 못해요."],
    true,
  );
  const run = frame(o, "할 일 목록");
  await run.getByPlaceholder("할 일을 입력하세요").fill("우유 사기");
  await run.getByRole("button", { name: "추가" }).click();
  await expect(run.getByText("우유 사기")).toBeVisible();

  // 새로고침해도 남음
  await o.reload();
  await expect(run.getByText("우유 사기")).toBeVisible();

  // 다른 기기(새 브라우저)에서 같은 계정으로 열어도 남음
  const other = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const o2 = await other.newPage();
  await devLogin(o2, "검증4 민지");
  await o2.goto(appUrl);
  await expect(frame(o2, "할 일 목록").getByText("우유 사기")).toBeVisible();
  await other.close();

  // 다른 멤버는 자기만의 빈 목록
  await m.goto(appUrl);
  const mrun = frame(m, "할 일 목록");
  await expect(mrun.getByText("할 일이 없어요")).toBeVisible();
  await expect(mrun.getByText("우유 사기")).toHaveCount(0);
  await close();
});

test("오류 고치기: 만든 사람에게만 문제 알림 → 새 코드로 바꾸면 사라짐", async ({ browser }) => {
  const { o, m, spaceUrl, close } = await twoMembers(browser, "검증5 민지", "검증5 준호");
  const fixed = fixture("balance");
  const broken = fixed.replace(
    "btn.onclick = () => vote(q.id, side);",
    "btn.onclick = () => voet(q.id, side);",
  );
  expect(broken).not.toBe(fixed);
  const appUrl = await upload(o, spaceUrl, broken);
  const run = frame(o, "밸런스 게임 투표");
  await run.getByRole("button", { name: /짜장면/ }).click();
  await expect(o.getByText("문제가 생겼어요")).toBeVisible();
  await expect(o.getByRole("button", { name: /AI에게 보낼 문장 복사/ })).toBeVisible();

  // 멤버에게는 알림이 보이지 않음
  await m.goto(appUrl);
  await frame(m, "밸런스 게임 투표")
    .getByRole("button", { name: /짜장면/ })
    .click();
  await expect(frame(m, "밸런스 게임 투표").getByRole("button", { name: /짬뽕/ })).toBeVisible();
  await expect(m.getByText("문제가 생겼어요")).toHaveCount(0);

  // 고친 코드로 바꾸기
  await o.goto(`${appUrl}/edit`);
  await o.getByLabel("코드 붙여 넣기").fill(fixed);
  await o.getByRole("button", { name: "바꾸기" }).click();
  await expect(o.getByText(/새 코드로 바꿨어요/)).toBeVisible();
  await o.goto(appUrl);
  await run.getByRole("button", { name: /짜장면/ }).click();
  await expect(run.getByRole("button", { name: /짜장면 100%/ })).toBeVisible();
  await expect(o.getByText("문제가 생겼어요")).toHaveCount(0);
  await close();
});
