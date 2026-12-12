import { type FrameLocator, type Page, expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 기본 HTML 템플릿 11개(2-7, 기념일은 2단계 ⑤, 같이 보며 하트는 ⑫ 3-3, 저녁 메뉴는 6+1): 소개 → 미리보기 → 공간에 올리기 → 실행 → 간단한 조작.
 * 휴대폰 폭(360px)에서 앱 화면이 옆으로 넘치지 않는지도 봅니다.
 */
interface Case {
  id: string;
  name: string;
  title: string;
  heading: string;
  act?: (run: FrameLocator) => Promise<void>;
}

const CASES: Case[] = [
  {
    id: "dinner-menu",
    name: "저녁 메뉴 정하기",
    title: "오늘 저녁 뭐 먹지?",
    heading: "오늘 저녁 뭐 먹지?",
    act: async (run) => {
      await run.getByRole("button", { name: /치킨/ }).click();
      await expect(run.getByRole("button", { name: /치킨/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await run.getByRole("button", { name: /다수결로/ }).click();
      await expect(run.getByText("오늘 저녁은")).toBeVisible();
      await expect(run.locator(".result .menu")).toHaveText("🍗 치킨");
      await run.getByLabel("메뉴 이름").fill("🍛 카레");
      await run.getByRole("button", { name: "더하기", exact: true }).click();
      await expect(run.getByRole("button", { name: /카레/ })).toBeVisible();
      await run.getByRole("button", { name: /룰렛 돌리기/ }).click();
      await expect(run.getByText(/룰렛으로 정했어요/)).toBeVisible();
    },
  },
  {
    id: "balance-game",
    name: "밸런스 게임",
    title: "우리끼리 밸런스 게임",
    heading: "밸런스 게임",
    act: async (run) => {
      await run.getByRole("button", { name: /평생 짜장면만 먹기/ }).click();
      await expect(run.getByRole("button", { name: /평생 짜장면만 먹기/ })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      await expect(run.getByText("100%").first()).toBeVisible();
    },
  },
  { id: "manitto", name: "마니또", title: "우리끼리 마니또", heading: "우리끼리 마니또" },
  {
    id: "trip-prep",
    name: "여행 준비 · 정산",
    title: "여행 준비 · 정산",
    heading: "",
    act: async (run) => {
      await run.getByLabel("준비물").fill("보조배터리");
      await run.getByRole("button", { name: "추가", exact: true }).click();
      await expect(run.getByText("보조배터리")).toBeVisible();
    },
  },
  {
    id: "surprise-rolling",
    name: "깜짝 롤링페이퍼",
    title: "깜짝 롤링페이퍼",
    heading: "깜짝 롤링페이퍼",
    act: async (run) => {
      await run.getByLabel("쪽지", { exact: true }).fill("생일 축하해!");
      await run.getByRole("button", { name: "쪽지 붙이기" }).click();
      await expect(run.getByText("지금까지 1장 모였어요")).toBeVisible();
    },
  },
  { id: "memory-quiz", name: "추억 퀴즈", title: "우리 추억 퀴즈", heading: "우리 추억 퀴즈" },
  {
    id: "time-capsule",
    name: "타임캡슐",
    title: "우리의 타임캡슐",
    heading: "우리의 타임캡슐",
    act: async (run) => {
      await run.getByRole("button", { name: "설정" }).click();
      await run.getByLabel("여는 날").fill("2030-01-01");
      await run.getByRole("button", { name: "저장" }).click();
      await run.getByLabel("편지").fill("2030년의 우리에게");
      await run.getByRole("button", { name: "타임캡슐에 넣기" }).click();
      await expect(run.getByText("내가 묻은 편지")).toBeVisible();
    },
  },
  {
    id: "chore-chart",
    name: "집안일 당번표",
    title: "우리집 집안일 당번",
    heading: "우리집 집안일 당번",
    act: async (run) => {
      await run.getByRole("button", { name: "내가 했어요" }).first().click();
      await expect(run.getByRole("button", { name: "했어요 ✓" })).toBeVisible();
    },
  },
  {
    id: "family-trip",
    name: "가족 여행 일정표",
    title: "가족 여행 일정표",
    heading: "가족 여행 일정표",
    act: async (run) => {
      await run.getByRole("button", { name: "+ 일정 추가" }).click();
      await run.getByLabel("무엇을 하나요?").fill("점심 - 물회");
      await run.getByRole("button", { name: "추가", exact: true }).click();
      await expect(run.getByText("점심 - 물회")).toBeVisible();
    },
  },
  {
    id: "anniversary",
    name: "기념일 D-day",
    title: "우리의 기념일",
    heading: "우리의 기념일",
    act: async (run) => {
      await run.getByRole("button", { name: "기념일 설정" }).click();
      await run.getByLabel("처음 만난 날 (1일)").fill("2026-01-01");
      await run.getByRole("button", { name: "저장" }).click();
      await expect(run.getByText(/\d+일째/).first()).toBeVisible();
      await expect(run.getByText("다가오는 날")).toBeVisible();
      await run.getByRole("button", { name: "📷 추억 남기기" }).click();
      await run.getByLabel("어떤 날이었나요?").fill("첫 데이트");
      await run.getByRole("button", { name: "남기기", exact: true }).click();
      await expect(run.getByText("첫 데이트")).toBeVisible();
    },
  },
  {
    id: "heart-together",
    name: "같이 보며 하트",
    title: "같이 보며 하트",
    heading: "같이 보며 하트",
    act: async (run) => {
      await run.getByRole("button", { name: "설정" }).click();
      await run.getByLabel("제목").fill("오늘 밤 영화");
      await run.getByRole("button", { name: "저장" }).click();
      await expect(run.getByText("오늘 밤 영화")).toBeVisible();
      await expect(run.getByText("민지(나)")).toBeVisible();
      await run.getByRole("button", { name: "하트 보내기" }).click();
      await expect(run.getByText("보낸 반응").locator("..")).toContainText("1");
    },
  },
];

/** 링크로 공유하지 않는 템플릿과 그 안내 */
const MEMBER_ONLY: Record<string, RegExp> = {
  manitto: /공간 멤버끼리 짝을 뽑아서/,
  anniversary: /사진을 공간 멤버끼리만 보도록/,
  "heart-together": /함께 보는 공간 멤버끼리만 반응을/,
};

/** 실행 칸(iframe) 문서가 옆으로 넘치지 않는지 */
async function expectNoSideScroll(page: Page) {
  const frame = page.frames().find((f) => f !== page.mainFrame());
  expect(frame, "실행 칸").toBeDefined();
  const [sw, cw] = (await frame?.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ])) ?? [1, 0];
  expect(sw, "앱 화면 가로 넘침").toBeLessThanOrEqual(cw);
}

for (const c of CASES) {
  test(`HTML 템플릿 ${c.id}: 소개 → 미리보기 → 올리기 → 실행(360px)`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await devLogin(page, "민지");
    await page
      .getByRole("link", { name: /내 공간/ })
      .first()
      .click();
    await page.getByRole("link", { name: /새 앱 만들기/ }).click();
    await page.getByRole("link", { name: new RegExp(c.name) }).click();

    // 소개 화면: 설명·앱 이름 기본값
    await expect(page.getByText("이렇게 써요")).toBeVisible();
    await expect(page.getByLabel("앱 이름")).toHaveValue(c.title);

    // 미리보기: 같은 코드가 메모리 저장소로 돌아감
    await page.getByRole("button", { name: "미리보기" }).click();
    const pv = page.frameLocator(`iframe[title="${c.title}"]`);
    if (c.heading) await expect(pv.getByRole("heading", { name: c.heading })).toBeVisible();
    else await expect(pv.locator("h1")).toBeVisible();
    await page.getByRole("button", { name: "미리보기 닫기" }).click();

    await page.getByRole("button", { name: "공간에 올리기" }).click();
    await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
    const run = page.frameLocator(`iframe[title="${c.title}"]`);
    if (c.heading) await expect(run.getByRole("heading", { name: c.heading })).toBeVisible();
    else await expect(run.locator("h1")).toBeVisible();
    // 만든 사람에게는 설정(⚙️) 단추가 보임
    await expect(
      run.getByRole("button", { name: /설정|문제 만들기|여행 정보/ }).first(),
    ).toBeVisible();
    await c.act?.(run);
    // 조건식(false)이나 빈 값이 글자로 찍히지 않음
    await expect(run.locator("body")).not.toContainText(/false|undefined|NaN|\[object /);
    await expectNoSideScroll(page);
    await shot(page, `t-${c.id}`);

    // 링크 공유: 마니또(멤버끼리 짝 뽑기)·기념일(사진)·같이 보며 하트(방)는 잠겨 있고, 나머지 기본 템플릿은 켤 수 있음
    await page.getByRole("link", { name: "공유" }).click();
    const locked = MEMBER_ONLY[c.id];
    if (locked) {
      await expect(page.getByText(locked)).toBeVisible();
      await expect(page.getByRole("switch").first()).toBeDisabled();
    } else {
      await expect(page.getByText(/앱 설정\(⚙️\)을 바꿀 수 없어요/)).toBeVisible();
      await expect(page.getByRole("switch").first()).toBeEnabled();
      await expect(page.getByText("그룹에서만 보기")).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}
