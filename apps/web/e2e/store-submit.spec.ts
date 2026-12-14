import { type Page, expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/** 공간에 바로 만든 직접 만든 HTML 앱(비밀 정답 포함) */
const APP_HTML = `<!doctype html><html><head><title>밸런스</title></head>
<body><h1>우리 밸런스 게임</h1><button>고르기</button>
<script type="application/ourkit-secrets">{ "answers": { "q1": ["사과"] } }</script>
</body></html>`;

async function makeHtmlApp(page: Page, spaceId: string, title: string) {
  const apiOrigin = test.info().config.metadata.apiOrigin as string;
  const status = await page.evaluate(
    async ({ origin, spaceId, title, html }) => {
      const r = await fetch(`${origin}/v1/spaces/${spaceId}/apps`, {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ engine: "html", title, html, config: {} }),
      });
      return r.status;
    },
    { origin: apiOrigin, spaceId, title, html: APP_HTML },
  );
  expect(status).toBe(201);
}

test("스토어 2단계: 앱 메뉴에서 신청 → 검수함에서 승인 → 스토어에 보이고 다른 사람이 가져감", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const makerCtx = await browser.newContext();
  const maker = await makerCtx.newPage();
  await devLogin(maker, "민지");
  await maker
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await expect(maker).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  const spaceId = new URL(maker.url()).pathname.split("/")[2];
  const appName = `밸런스 ${Date.now().toString(36)}`;
  await makeHtmlApp(maker, spaceId, appName);
  await maker.reload();

  // 앱 '⋯' 메뉴 > 스토어에 올리기 → 신청 화면(이름·별명 미리 채움)
  await maker.getByRole("button", { name: `${appName} 메뉴` }).click();
  await maker.getByRole("link", { name: "스토어에 올리기" }).click();
  await expect(maker).toHaveURL(/\/me\/store\/new\?app=/);
  await expect(maker.getByLabel("스토어에 보일 이름")).toHaveValue(appName);
  await expect(maker.getByLabel("만든 사람 별명")).toHaveValue("민지");
  await expect(maker.getByText("비밀 값은 사본에 들어가지 않아요")).toBeVisible();
  const send = maker.getByRole("button", { name: "검수 받기" });
  await expect(send).toBeDisabled();
  await maker.getByLabel("한 줄 소개").fill("둘이 번갈아 고르는 밸런스 게임");
  await maker.getByLabel("🎲").click();
  await maker.getByText("커플", { exact: true }).click();
  await maker.getByLabel("만든 사람 별명").fill("밸런스장인");
  await maker.getByText("내가 직접 만든 앱이고").click();
  await shot(maker, "store-submit-form");
  await send.click();

  // 스토어에 올린 앱: 검수 중. 스토어에는 아직 없음
  await expect(maker).toHaveURL(/\/me\/store$/);
  const mine = maker.getByRole("listitem").filter({ hasText: appName });
  await expect(mine).toContainText("검수 중");
  await shot(maker, "store-mine-pending");
  await maker.goto("/store");
  await expect(maker.getByRole("link", { name: new RegExp(appName) })).toHaveCount(0);

  // 내 정보 > 스토어 검수함(e2e 서버는 모두 운영자) → 써 보고 승인
  await maker.goto("/me");
  await maker.getByRole("link", { name: /스토어 검수함/ }).click();
  await expect(maker).toHaveURL(/\/admin\/store$/);
  await maker.getByRole("link", { name: new RegExp(appName) }).click();
  await expect(maker.getByRole("heading", { name: appName })).toBeVisible();
  await expect(maker.getByText("밸런스장인 님")).toBeVisible();
  const frame = maker.frameLocator(`iframe[title="${appName}"]`);
  await expect(frame.getByRole("heading", { name: "우리 밸런스 게임" })).toBeVisible();
  await shot(maker, "store-admin-item");
  await maker.getByRole("button", { name: "승인하고 게시" }).click();
  await expect(maker.getByText("승인했어요")).toBeVisible();

  // 홈에 결과 알림 한 번
  await maker.goto("/");
  const notice = maker.getByRole("region", { name: "스토어에 올라갔어요" });
  await expect(notice).toContainText(appName);
  await shot(maker, "store-result-home");
  await notice.getByRole("button", { name: "확인" }).click();
  await expect(notice).toBeHidden();
  await maker.reload();
  await expect(maker.getByRole("heading", { name: "내 공간" })).toBeVisible();
  await expect(maker.getByRole("region", { name: "스토어에 올라갔어요" })).toHaveCount(0);

  // 다른 사람: 로그인 없이 스토어에서 보고, 로그인해서 가져가기
  const otherCtx = await browser.newContext();
  const other = await otherCtx.newPage();
  await other.goto("/store?cat=couple&sort=new");
  const card = other.getByRole("link", { name: new RegExp(appName) });
  await expect(card).toContainText("밸런스장인 님이 만든 앱");
  await shot(other, "store-user-card");
  await card.click();
  await expect(other.getByRole("heading", { name: appName })).toBeVisible();
  await expect(other.getByText("밸런스장인 님이 만든 앱")).toBeVisible();
  await expect(other.getByRole("button", { name: "신고하기" })).toBeVisible();
  await shot(other, "store-user-item");
  const itemUrl = other.url();
  await devLogin(other, "다니");
  await other.goto(itemUrl);
  await expect(other.getByRole("heading", { name: appName })).toBeVisible();
  await other.getByRole("button", { name: "공간에 가져오기" }).click();
  await other.getByRole("alertdialog").getByRole("button", { name: /내 공간/ }).click();
  await expect(other).toHaveURL(/\/s\/[0-9a-f-]{36}\/new\/u-[0-9a-f-]{36}$/);
  await other.getByRole("button", { name: /공간에 올리기/ }).click();
  await expect(other).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const run = other.frameLocator("iframe").first();
  await expect(run.getByRole("heading", { name: "우리 밸런스 게임" })).toBeVisible();

  // 가져온 앱은 다시 올릴 수 없음(메뉴에 없음)
  await other.goto("/me/store/new");
  await expect(other.getByText("아직 올릴 수 있는 앱이 없어요")).toBeVisible();

  await makerCtx.close();
  await otherCtx.close();
});
