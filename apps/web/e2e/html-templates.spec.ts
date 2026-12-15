import { type FrameLocator, type Page, expect, test } from "@playwright/test";
import { devLogin, pickTemplate, shot } from "./helpers";

/**
 * 기본 HTML 템플릿 20개(2-7, 기념일은 2단계 ⑤, 같이 보며 하트는 ⑫ 3-3, 저녁 메뉴는 6+1, 뽑기·커플·모임 9개는 2026-12-15):
 * 소개 → 미리보기 → 공간에 올리기 → 실행 → 간단한 조작.
 * 휴대폰 폭(360px)에서 앱 화면이 옆으로 넘치지 않는지도 봅니다.
 */
interface Case {
  id: string;
  name: string;
  title: string;
  heading: string;
  /** 만든 사람용 설정(⚙️) 단추가 없는 앱이면 false */
  settings?: false;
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
  {
    id: "ladder",
    name: "사다리 타기",
    title: "사다리 타기",
    heading: "사다리 타기",
    settings: false,
    act: async (run) => {
      await run.getByPlaceholder("이름 더하기").fill("준호");
      await run.getByRole("button", { name: "더하기", exact: true }).click();
      await run.getByRole("button", { name: "사다리 만들기" }).click();
      await run.getByRole("button", { name: "민지 사다리 타기" }).click();
      await run.getByRole("button", { name: "모두 보기" }).click();
      await expect(run.getByRole("button", { name: "다시 가리기" })).toBeVisible();
    },
  },
  {
    id: "roulette",
    name: "룰렛 돌리기",
    title: "룰렛 돌리기",
    heading: "룰렛 돌리기",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "🍽️ 메뉴" }).click();
      await run.getByRole("button", { name: "🎡 돌리기" }).click();
      await expect(run.locator(".won")).toContainText(/치킨|피자|짜장면|떡볶이|초밥|햄버거/, {
        timeout: 10_000,
      });
    },
  },
  {
    id: "lots",
    name: "제비뽑기",
    title: "제비뽑기",
    heading: "제비뽑기",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "제비 만들기" }).click();
      await run.getByRole("button", { name: "1번 종이 고르기" }).click();
      await expect(run.getByRole("button", { name: /^민지: / })).toBeVisible();
    },
  },
  {
    id: "team-maker",
    name: "팀·순서 정하기",
    title: "팀·순서 정하기",
    heading: "팀·순서 정하기",
    settings: false,
    act: async (run) => {
      await run.getByLabel("이름", { exact: true }).fill("준호");
      await run.getByRole("button", { name: "더하기", exact: true }).click();
      await run.getByRole("button", { name: "🎲 팀 나누기" }).click();
      await expect(run.getByText("A팀").first()).toBeVisible();
    },
  },
  {
    id: "couple-questions",
    name: "오늘의 질문",
    title: "오늘의 질문",
    heading: "오늘의 질문",
    settings: false,
    act: async (run) => {
      await run.getByLabel("내 답").fill("같이 바다 보러 가기");
      await run.getByRole("button", { name: "답하기" }).click();
      await expect(run.getByRole("button", { name: "내 답 고치기" })).toBeVisible();
    },
  },
  {
    id: "couple-ledger",
    name: "커플 가계부",
    title: "커플 가계부",
    heading: "커플 가계부",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "＋ 쓴 돈 적기" }).click();
      await run.getByLabel("금액(원)").fill("25000");
      await run.getByRole("button", { name: "적기", exact: true }).click();
      await expect(run.getByText("25,000원").first()).toBeVisible();
      // 누가 냈는지는 적지 않음(정산 없음)
      await expect(run.locator("body")).not.toContainText(/정산|누가 냈/);
    },
  },
  {
    id: "meet-date",
    name: "약속 날짜 정하기",
    title: "약속 날짜 정하기",
    heading: "약속 날짜 정하기",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "＋ 새 약속" }).click();
      await run.getByLabel("무슨 약속인가요?").fill("연말 모임");
      await run.locator(".cal button:not([disabled])").last().click();
      await run.getByRole("button", { name: "만들기", exact: true }).click();
      await run
        .getByRole("button", { name: / 돼요$/ })
        .first()
        .click();
      await run.getByRole("button", { name: "이 날로 확정" }).click();
      await expect(run.getByText("연말 모임 날짜가 정해졌어요")).toBeVisible();
    },
  },
  {
    id: "role-cards",
    name: "역할 카드",
    title: "역할 카드",
    heading: "역할 카드",
    settings: false,
    act: async (run) => {
      // 혼자인 공간: 두 명 이상일 때 쓸 수 있다고 안내
      await expect(run.getByText(/두 명 이상일 때/)).toBeVisible();
      await expect(run.getByRole("button", { name: "게임 열기" })).toBeDisabled();
    },
  },
  {
    id: "habit-challenge",
    name: "같이 습관 챌린지",
    title: "같이 습관 챌린지",
    heading: "같이 습관 챌린지",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "＋ 새 챌린지" }).click();
      await run.getByRole("button", { name: "🚶 하루 만 보 걷기" }).click();
      await run.getByRole("button", { name: "시작하기" }).click();
      await run.getByRole("button", { name: /오늘 체크/ }).click();
      await expect(run.getByRole("button", { name: /오늘 완료/ })).toBeVisible();
    },
  },
  // 게임(결정 2026-12-15)
  {
    id: "reaction",
    name: "반응속도 테스트",
    title: "반응속도 테스트",
    heading: "반응속도 테스트",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: /눌러서 시작/ }).click();
      const go = run.getByRole("button", { name: /지금!/ });
      await expect(go).toBeVisible({ timeout: 8000 });
      await go.click();
      await expect(run.getByRole("button", { name: /\d+ms/ })).toBeVisible();
    },
  },
  {
    id: "ten-seconds",
    name: "10초 멈추기",
    title: "10초 멈추기",
    heading: "10초 멈추기",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "시작", exact: true }).click();
      await run.getByRole("button", { name: "멈춤!" }).waitFor();
      await new Promise((r) => setTimeout(r, 1300));
      await run.getByRole("button", { name: "멈춤!" }).click();
      await expect(run.getByRole("button", { name: "다시 하기" })).toBeVisible();
    },
  },
  {
    id: "one-to-25",
    name: "1 to 25",
    title: "1 to 25",
    heading: "1 to 25",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "시작하기" }).click();
      for (let i = 1; i <= 25; i++) {
        await run.getByRole("button", { name: String(i), exact: true }).click();
      }
      await expect(run.getByText("기록", { exact: true }).first()).toBeVisible();
      await expect(run.getByRole("button", { name: "다시 하기" })).toBeVisible();
    },
  },
  {
    id: "tap-rush",
    name: "연타 챌린지",
    title: "연타 챌린지",
    heading: "연타 챌린지",
    settings: false,
    act: async (run) => {
      const tap = run.getByRole("button", { name: /눌러서 시작!/ });
      await tap.click();
      for (let i = 0; i < 5; i++) await run.locator("button.tap").click();
      await expect(run.getByRole("button", { name: /다시 도전!/ })).toBeVisible({
        timeout: 9000,
      });
    },
  },
  {
    id: "bomb-pass",
    name: "폭탄 돌리기",
    title: "폭탄 돌리기",
    heading: "폭탄 돌리기",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: /짧게/ }).click();
      await run.getByRole("button", { name: "시작!" }).click();
      await run.getByRole("button", { name: /말했어요, 넘기기/ }).click();
      await expect(run.getByText("펑!")).toBeVisible({ timeout: 15000 });
      await expect(run.getByText("지금 폰을 든 사람이 벌칙!")).toBeVisible();
    },
  },
  {
    id: "up-down",
    name: "업다운",
    title: "업다운",
    heading: "업다운",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "5", exact: true }).click();
      await run.getByRole("button", { name: "0", exact: true }).click();
      await run.getByRole("button", { name: "부르기" }).click();
      await expect(run.getByText(/UP ⬆|DOWN ⬇|💥/).first()).toBeVisible();
    },
  },
  {
    id: "telepathy",
    name: "텔레파시",
    title: "텔레파시",
    heading: "텔레파시",
    settings: false,
    act: async (run) => {
      await run.getByRole("button", { name: "첫 질문 받기" }).click();
      await run.locator(".opt").first().click();
      await expect(run.getByText("골랐어요! 모두 고르면 공개돼요")).toBeVisible();
    },
  },
  {
    id: "finger-pick",
    name: "손가락 고르기",
    title: "손가락 고르기",
    heading: "손가락 고르기",
    settings: false,
    act: async (run) => {
      const pad = run.locator(".pad");
      for (const [id, x] of [
        [1, 80],
        [2, 200],
      ]) {
        await pad.dispatchEvent("pointerdown", {
          pointerId: id,
          clientX: x,
          clientY: 300,
          isPrimary: id === 1,
          bubbles: true,
        });
      }
      await expect(run.getByText("골랐어요!")).toBeVisible({ timeout: 6000 });
    },
  },
];

/** 링크로 공유하지 않는 템플릿과 그 안내 */
const MEMBER_ONLY: Record<string, RegExp> = {
  manitto: /공간 멤버끼리 짝을 뽑아서/,
  anniversary: /사진을 공간 멤버끼리만 보도록/,
  "heart-together": /함께 보는 공간 멤버끼리만 반응을/,
  "couple-questions": /공간 멤버가 모두 답해야 답이 열려서/,
  "role-cards": /공간 멤버에게 카드를 한 장씩 나눠 줘서/,
  telepathy: /공간 멤버가 모두 골라야 답이 공개돼서/,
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
    await pickTemplate(page, new RegExp(c.name));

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
    if (c.settings !== false) {
      await expect(
        run.getByRole("button", { name: /설정|문제 만들기|여행 정보/ }).first(),
      ).toBeVisible();
    }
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
