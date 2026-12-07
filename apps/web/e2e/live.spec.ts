import { type Page, expect, test } from "@playwright/test";
import { devLogin, joinAsGuest, openTemplate, turnOnLink } from "./helpers";

/**
 * 즉시 반영(⑫ 3-2)과 방(3-3): 두 사람이 같은 앱을 열고 한쪽이 쓰면 2초 안에 다른 쪽에 보입니다.
 * 보조 다시 불러오기는 10초(연결 전)·60초(연결 중)라, 2초 안에 보이면 실시간 알림 덕분입니다.
 */
const FAST = { timeout: 2_000 };

/** 이 화면의 실시간 연결이 열려 hello 를 받으면 끝나는 약속. 화면을 열기 전에 불러 둡니다. */
function liveReady(page: Page) {
  return new Promise<void>((resolve) => {
    page.on("websocket", (ws) => {
      if (!ws.url().includes("/live")) return;
      ws.on("framereceived", (f) => {
        if (String(f.payload).includes('"t":"hello"')) resolve();
      });
    });
  });
}

test("기본 엔진(롤링페이퍼): 멤버와 링크 참여자가 서로 쓴 카드를 바로 봄", async ({ browser }) => {
  const ownerCtx = await browser.newContext();
  const owner = await ownerCtx.newPage();
  await devLogin(owner, "민지");
  await openTemplate(owner, /^롤링페이퍼/);
  await owner.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
  await expect(owner).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = owner.url();
  const linkUrl = await turnOnLink(owner);
  await owner.getByText("모두에게 공개", { exact: true }).click();
  await expect(owner.getByRole("radio", { name: /모두에게 공개/ })).toBeChecked();

  const ownerLive = liveReady(owner);
  await owner.goto(appUrl);
  await expect(owner.getByTestId("message-count")).toHaveText("메시지 0개");
  await ownerLive;

  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  const guestLive = liveReady(guest);
  await guest.goto(linkUrl);
  await guest.getByLabel("닉네임").fill("하니");
  await guest.getByRole("button", { name: "참여하기" }).click();
  await expect(guest.getByText("하니(으)로 참여 중")).toBeVisible();
  await guestLive;

  // 참여자가 남기면 → 만든 사람 화면에 바로
  await guest.getByLabel("메시지", { exact: true }).fill("늘 고마워");
  await guest.getByRole("button", { name: "남기기" }).click();
  await expect(guest.getByTestId("message-card")).toHaveCount(1);
  await expect(owner.getByText("늘 고마워")).toBeVisible(FAST);

  // 만든 사람이 남기면 → 참여자 화면에 바로
  await owner.getByLabel("메시지", { exact: true }).fill("생일 축하해!");
  await owner.getByRole("button", { name: "남기기" }).click();
  await expect(guest.getByText("생일 축하해!")).toBeVisible(FAST);

  await ownerCtx.close();
  await guestCtx.close();
});

test("HTML 앱(가족 여행 일정표): 참여자가 남긴 일정이 만든 사람 실행 칸에 바로", async ({
  page,
  browser,
}) => {
  await devLogin(page, "민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /가족 여행 일정표/ }).click();
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = page.url();
  const url = await turnOnLink(page);

  const hostLive = liveReady(page);
  await page.goto(appUrl);
  const host = page.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(host.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  await hostLive;

  const { ctx, page: guest } = await joinAsGuest(browser, url, "이모");
  const run = guest.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(run.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  await run.getByRole("button", { name: "+ 일정 추가" }).click();
  await run.getByLabel("무엇을 하나요?").fill("저녁 - 흑돼지");
  await run.getByRole("button", { name: "추가", exact: true }).click();
  await expect(run.getByText("저녁 - 흑돼지")).toBeVisible();

  await expect(host.getByText("저녁 - 흑돼지")).toBeVisible(FAST);
  await ctx.close();
});

/** 방(⑫ 3-3)을 쓰는 작은 HTML 앱: 지금 있는 사람과 받은 하트를 보여 줌 */
const HEART_APP = `<!doctype html><html lang="ko"><head><title>같이 하트</title></head><body>
<h1>같이 하트</h1>
<p id="people">-</p>
<button id="heart" type="button">하트 보내기</button>
<ul id="got" aria-label="받은 하트"></ul>
<script>
var ok = window.ourkit;
ok.room.on("people", function (ps) {
  document.getElementById("people").textContent = "지금 " + ps.map(function (p) { return p.name + (p.isMe ? "(나)" : ""); }).join(", ");
});
ok.room.on("signal", function (d, from) {
  var li = document.createElement("li");
  li.textContent = from.name + " → " + d.type;
  document.getElementById("got").appendChild(li);
});
document.getElementById("heart").onclick = function () { ok.room.send({ type: "하트" }); };
</script></body></html>`;

test("방: 공간 멤버끼리 지금 있는 사람을 보고 신호를 주고받음", async ({ browser }) => {
  const oc = await browser.newContext();
  const o = await oc.newPage();
  await devLogin(o, "민지");
  await o
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await o.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await o.getByTestId("invite-url").textContent())?.trim() ?? "";

  await o.getByRole("link", { name: /새 앱 만들기/ }).click();
  await o.getByRole("link", { name: /AI로 만들기/ }).click();
  await o.getByLabel("코드 붙여 넣기").fill(`\`\`\`html\n${HEART_APP}\n\`\`\``);
  await expect(o.getByRole("list", { name: "올리기 전 검사" })).toContainText("올릴 수 있어요");
  await o.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(o).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = o.url();
  const orun = o.frameLocator('iframe[title="같이 하트"]');
  await expect(orun.locator("#people")).toHaveText("지금 민지(나)");

  const mc = await browser.newContext();
  const m = await mc.newPage();
  await devLogin(m, "준호");
  await m.goto(invite);
  await m.getByRole("button", { name: "함께하기" }).click();
  await expect(m).toHaveURL(/\/s\//);
  await m.goto(appUrl);
  const mrun = m.frameLocator('iframe[title="같이 하트"]');

  // 들어오면 서로의 목록에 바로
  await expect(mrun.locator("#people")).toContainText("준호(나)");
  await expect(mrun.locator("#people")).toContainText("민지");
  await expect(orun.locator("#people")).toContainText("준호", FAST);

  // 신호: 받는 쪽에만 바로(보낸 사람에게는 돌아오지 않음)
  await mrun.getByRole("button", { name: "하트 보내기" }).click();
  await expect(orun.getByRole("listitem")).toHaveText(["준호 → 하트"], FAST);
  await orun.getByRole("button", { name: "하트 보내기" }).click();
  await expect(mrun.getByRole("listitem")).toHaveText(["민지 → 하트"], FAST);
  await expect(orun.getByRole("listitem")).toHaveCount(1);

  // 나가면 남은 사람 목록에서 빠짐
  await mc.close();
  await expect(orun.locator("#people")).toHaveText("지금 민지(나)", FAST);
  await oc.close();
});

test("방: 링크 참여자는 방을 쓸 수 없음(room_members_only)", async ({ page, browser }) => {
  await devLogin(page, "민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /가족 여행 일정표/ }).click();
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const url = await turnOnLink(page);

  const { ctx, page: guest } = await joinAsGuest(browser, url, "이모");
  const run = guest.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(run.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  const frame = guest.frames().find((f) => f.url().includes("/run/h/"));
  if (!frame) throw new Error("실행 칸을 찾지 못함");
  // 연결이 열리기 전엔 unavailable, 열린 뒤엔 멤버가 아니라서 거부
  await expect
    .poll(() =>
      frame.evaluate(() =>
        (
          window as unknown as { ourkit: { room: { send: (d: unknown) => Promise<unknown> } } }
        ).ourkit.room
          .send({ type: "하트" })
          .then(
            () => "ok",
            (e: { code: string }) => e.code,
          ),
      ),
    )
    .toBe("room_members_only");
  await ctx.close();
});

test("기본 템플릿(같이 보며 하트): 멤버끼리 지금 보는 사람과 하트를 바로", async ({ browser }) => {
  const oc = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const o = await oc.newPage();
  await devLogin(o, "민지");
  await o
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await o.getByRole("button", { name: "초대 링크 만들기" }).click();
  const invite = (await o.getByTestId("invite-url").textContent())?.trim() ?? "";
  await o.getByRole("link", { name: /새 앱 만들기/ }).click();
  await o.getByRole("link", { name: /같이 보며 하트/ }).click();
  await o.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(o).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const appUrl = o.url();
  const orun = o.frameLocator('iframe[title="같이 보며 하트"]');
  await expect(orun.getByText("민지(나)")).toBeVisible();

  const mc = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const m = await mc.newPage();
  await devLogin(m, "준호");
  await m.goto(invite);
  await m.getByRole("button", { name: "함께하기" }).click();
  await expect(m).toHaveURL(/\/s\//);
  await m.goto(appUrl);
  const mrun = m.frameLocator('iframe[title="같이 보며 하트"]');
  await expect(mrun.getByText("준호(나)")).toBeVisible();
  await expect(orun.getByLabel("지금 보는 사람")).toContainText("준호", FAST);

  await mrun.getByRole("button", { name: "하트 보내기" }).click();
  await expect(orun.getByRole("list", { name: "받은 반응" })).toContainText("준호 ❤️", FAST);
  await orun.getByRole("button", { name: "😂 보내기" }).click();
  await expect(mrun.getByRole("list", { name: "받은 반응" })).toContainText("민지 😂", FAST);

  await mc.close();
  await expect(orun.getByLabel("지금 보는 사람")).not.toContainText("준호", FAST);
  await oc.close();
});
