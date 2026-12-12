import { type Page, expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

interface SentEvent {
  name: string;
  props: Record<string, unknown>;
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
