import { type Page, expect, test } from "@playwright/test";
import { devLogin, turnOnLink } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

interface SentEvent {
  name: string;
  props: Record<string, unknown>;
  template?: string;
  spaceKind?: string;
}

/** 이 페이지가 보낸 사용 기록을 모읍니다. */
function collectEvents(page: Page) {
  const events: SentEvent[] = [];
  let requests = 0;
  let dropped = 0;
  page.on("response", async (res) => {
    if (res.request().method() !== "POST" || !res.url().endsWith("/v1/events")) return;
    const body = (await res.json().catch(() => ({}))) as { dropped?: number };
    dropped += body.dropped ?? 0;
  });
  page.on("request", (req) => {
    if (req.method() !== "POST" || !req.url().endsWith("/v1/events")) return;
    requests += 1;
    const body = JSON.parse(req.postData() ?? "{}") as { events?: SentEvent[] };
    events.push(...(body.events ?? []));
  });
  return { events, requests: () => requests, dropped: () => dropped };
}

/** 사용 기록(2-2): 화면 이동이 기록되고, '사용 기록 보내지 않기'를 켜면 아무것도 보내지 않음 */
test("화면 이동을 기록하고, 끄면 보내지 않음", async ({ page }) => {
  test.setTimeout(60_000);
  const sent = collectEvents(page);
  await devLogin(page, "기록민지");
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  await page.getByRole("button", { name: "취소" }).click();
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/s\//);

  // 10초마다 보냄
  await expect
    .poll(() => sent.events.some((e) => e.name === "screen_view" && e.props.screen === "space"), {
      timeout: 15_000,
    })
    .toBe(true);
  const names = sent.events.map((e) => `${e.name}:${String(e.props.screen ?? "")}`);
  expect(names).toEqual(
    expect.arrayContaining([
      "screen_view:login",
      "screen_view:home",
      "space_create_start:",
      "screen_view:space",
    ]),
  );
  expect(sent.events).toContainEqual(
    expect.objectContaining({
      name: "screen_leave",
      props: expect.objectContaining({ screen: "home", how: "nav" }),
    }),
  );

  // 서버가 하나도 버리지 않음(화면이 보내는 모양이 목록과 맞음)
  expect(sent.dropped()).toBe(0);

  // 끄기
  await page.goto("/me");
  const off = page.getByRole("switch", { name: /사용 기록 보내지 않기/ });
  await expect(off).not.toBeChecked();
  await off.click();
  await expect(off).toBeChecked();
  const before = sent.requests();

  // 끈 뒤로는 화면을 옮기고 기다려도(새로 고침 포함) 보내지 않음
  await page.goto("/");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.waitForTimeout(11_000);
  expect(sent.requests()).toBe(before);

  // 다시 켜면 보냄
  await page.goto("/me");
  await page.getByRole("switch", { name: /사용 기록 보내지 않기/ }).click();
  await page.goto("/");
  await expect.poll(() => sent.requests(), { timeout: 15_000 }).toBeGreaterThan(before);
});

/** 사용 기록(2-3): AI로 만들기에서 ②에서 나가면 make_exit(last_step=2), 다시 오면 "어디서 막혔나요?"를 한 번 물음 */
test("AI로 만들기: 나간 단계를 남기고, 돌아오면 이유를 물음", async ({ browser }) => {
  test.setTimeout(90_000);
  const ctx = await browser.newContext({
    viewport: { width: 360, height: 740 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await ctx.newPage();
  const sent = collectEvents(page);
  const waitFor = async (name: string) =>
    expect
      .poll(() => sent.events.filter((e) => e.name === name), { timeout: 15_000 })
      .not.toEqual([]);

  await devLogin(page, "만들기민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  // 지난번 기록이 없으면 묻지 않음
  await expect(page.getByText("지난번엔 어디서 막혔나요?")).toHaveCount(0);
  await page.getByLabel("어떤 앱을 만들까요?").fill("저녁 메뉴 투표");
  await page.getByRole("button", { name: "AI에게 보낼 부탁 글 복사" }).click();
  await page.getByRole("button", { name: "다음: AI 열기" }).click();

  // ②에서 뒤로 나감 → 바로(keepalive) make_exit
  await page.goBack();
  await waitFor("make_exit");
  expect(sent.events).toContainEqual(
    expect.objectContaining({ name: "make_prompt_copy", props: { idea_len: "1-49", ok: true } }),
  );
  expect(sent.events.filter((e) => e.name === "make_step").map((e) => e.props.step)).toEqual([
    1, 2,
  ]);
  const exit = sent.events.find((e) => e.name === "make_exit");
  expect(exit?.props).toMatchObject({ last_step: 2, last_issues: [], had_code: false });
  expect(exit).toMatchObject({ spaceKind: expect.any(String) });

  // 다시 오면 한 번 물음 → 고르면 사라지고 기록
  await page.getByRole("link", { name: /AI로 만들기/ }).click();
  const ask = page.getByRole("region", { name: "지난번엔 어디서 막혔나요?" });
  await expect(ask).toBeVisible();
  await page.screenshot({ path: "test-results/make-exit-ask.png" });
  await ask.getByRole("button", { name: "오류가 안 고쳐졌어요" }).click();
  await expect(ask).toHaveCount(0);

  // 코드를 넣으면 검사 결과(걸린 항목 이름만), 올리면 make_upload 이고 make_exit 은 없음
  await page
    .getByLabel("코드 붙여 넣기")
    .fill('<title>메모</title><script>localStorage.setItem("a","1")</script>');
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await page.getByRole("button", { name: "그래도 올리기" }).click();
  await expect(page).toHaveURL(/\/a\//);
  await waitFor("make_upload");
  const exits = sent.events.filter((e) => e.name === "make_exit").length;
  expect(sent.events).toContainEqual(
    expect.objectContaining({ name: "make_exit_reason", props: { reason: "error_stuck" } }),
  );
  expect(sent.events).toContainEqual(
    expect.objectContaining({
      name: "make_check",
      props: { result: "warn", issues: ["local_only"] },
    }),
  );
  expect(sent.events.find((e) => e.name === "make_upload")?.props).toMatchObject({
    ok: true,
    rounds: 0,
  });
  await page.waitForTimeout(1000);
  expect(sent.events.filter((e) => e.name === "make_exit").length).toBe(exits);
  expect(sent.dropped()).toBe(0);
  // 다음에 와도 다시 묻지 않음(올렸고, 이미 답함)
  await page.goto(page.url().replace(/\/a\/.*/, "/"));
  await ctx.close();
});

/** 사용 기록(2-4): 템플릿 목록 → 열기 → 만들기 → 앱 열림, 링크 참여자의 열기 → 참여 → 앱 열림 */
test("템플릿·앱·링크 기록", async ({ page, browser }) => {
  test.setTimeout(90_000);
  const sent = collectEvents(page);
  await devLogin(page, "기록템플릿");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await page.getByRole("link", { name: /새 앱 만들기/ }).click();
  await page.getByRole("link", { name: /가족 여행 일정표/ }).click();
  await page.getByRole("button", { name: "공간에 올리기" }).click();
  await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
  const run = page.frameLocator('iframe[title="가족 여행 일정표"]');
  await expect(run.getByRole("heading", { name: "가족 여행 일정표" })).toBeVisible();
  const url = await turnOnLink(page);

  await expect
    .poll(() => sent.events.some((e) => e.name === "app_open"), { timeout: 15_000 })
    .toBe(true);
  const tpl = "family-trip";
  expect(sent.events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "tpl_list_view", spaceKind: expect.any(String) }),
      expect.objectContaining({ name: "tpl_open", template: tpl }),
      expect.objectContaining({ name: "tpl_create", template: tpl }),
      expect.objectContaining({
        name: "app_open",
        template: tpl,
        props: expect.objectContaining({ engine: "html", via: "space" }),
      }),
    ]),
  );
  expect(sent.events.filter((e) => e.name === "app_open")).toHaveLength(1);
  expect(sent.dropped()).toBe(0);

  // 링크 참여자(로그인 안 함)
  const ctx = await browser.newContext();
  const guest = await ctx.newPage();
  const gsent = collectEvents(guest);
  await guest.goto(url);
  await guest.getByLabel("닉네임").fill("이모");
  await guest.getByRole("button", { name: "참여하기" }).click();
  await expect(guest.getByText("이모(으)로 참여 중")).toBeVisible();
  await expect(
    guest
      .frameLocator('iframe[title="가족 여행 일정표"]')
      .getByRole("heading", { name: "가족 여행 일정표" }),
  ).toBeVisible();
  await expect
    .poll(() => gsent.events.some((e) => e.name === "app_open"), { timeout: 15_000 })
    .toBe(true);
  expect(gsent.events).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ name: "link_open", template: tpl }),
      expect.objectContaining({ name: "link_join", template: tpl }),
      expect.objectContaining({
        name: "app_open",
        template: tpl,
        props: expect.objectContaining({ via: "link" }),
      }),
    ]),
  );
  // 가입하러 가기
  await guest.getByRole("link", { name: /나도 만들기/ }).click();
  await expect
    .poll(() => gsent.events.some((e) => e.name === "link_signup_click"), { timeout: 15_000 })
    .toBe(true);
  expect(gsent.dropped()).toBe(0);
  await ctx.close();
});
