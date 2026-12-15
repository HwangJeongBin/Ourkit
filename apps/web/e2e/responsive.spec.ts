import { type Page, expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

/**
 * 기기 크기마다 맞는 화면(결정 2026-12-15): 휴대폰은 그대로, 패드(768~)는 카드 3칸,
 * 노트북(1024~)은 하단 탭 대신 왼쪽 메뉴와 카드 4칸, 앱 소개는 왼쪽 첫 화면·오른쪽 설명.
 */
const SIZES = [
  { name: "phone", width: 390, height: 844, cols: 2 },
  { name: "pad", width: 820, height: 1180, cols: 3 },
  { name: "laptop", width: 1280, height: 800, cols: 4 },
] as const;

/** 목록 첫 줄에 놓인 칸 수: 첫 항목과 위쪽이 같은 항목 수 */
async function firstRowCount(page: Page, list: ReturnType<Page["getByRole"]>) {
  const tops = await list
    .getByRole("listitem")
    .evaluateAll((xs) => xs.map((x) => Math.round(x.getBoundingClientRect().top)));
  return tops.filter((t) => t === tops[0]).length;
}

async function noSideScroll(page: Page) {
  const over = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(over).toBeLessThanOrEqual(0);
}

for (const size of SIZES) {
  test(`기기 크기 ${size.name}(${size.width}px): 메뉴 위치·카드 칸 수·앱 소개 배치`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: size.width, height: size.height });
    await devLogin(page, `화면${size.name}`);

    // 메뉴: 노트북은 왼쪽 세로, 나머지는 아래
    const nav = page.getByRole("navigation", { name: "주요 메뉴" });
    const box = await nav.boundingBox();
    if (!box) throw new Error("메뉴가 없어요");
    if (size.cols === 4) {
      expect(box.x).toBe(0);
      expect(box.width).toBeLessThan(300);
      expect(box.height).toBeGreaterThan(size.height - 2);
    } else {
      expect(box.y + box.height).toBeGreaterThan(size.height - 2);
      expect(box.width).toBe(size.width);
    }
    await noSideScroll(page);
    await shot(page, `r-${size.name}-home`);

    // 스토어: 카드 칸 수
    await nav.getByRole("link", { name: "스토어" }).click();
    const all = page.getByRole("region", { name: "모든 앱" }).getByRole("list").last();
    await expect(all.getByRole("listitem").first()).toBeVisible();
    expect(await firstRowCount(page, all)).toBe(size.cols);
    await noSideScroll(page);
    await shot(page, `r-${size.name}-store`);

    // 앱 소개: 노트북은 '이런 앱이에요'가 앱 이름 왼쪽, 나머지는 아래
    await page.goto("/store/grocery-list");
    const name = page.getByRole("heading", { name: "장보기 리스트", level: 1 });
    const screen = page.getByRole("heading", { name: "이런 앱이에요" });
    await expect(screen).toBeVisible();
    const n = await name.boundingBox();
    const s = await screen.boundingBox();
    if (!n || !s) throw new Error("앱 소개가 없어요");
    // 가져오기 버튼: 노트북은 오른쪽 칸 안, 나머지는 화면 아래 하단 탭 바로 위에 떠 있음
    const add = page.getByRole("button", { name: "공간에 가져오기" });
    await expect(add).toHaveCount(1);
    const a = await add.boundingBox();
    if (!a) throw new Error("가져오기 버튼이 없어요");
    if (size.cols === 4) {
      expect(s.x + s.width).toBeLessThan(n.x);
      expect(a.x).toBeGreaterThanOrEqual(n.x - 40);
    } else {
      expect(s.y).toBeGreaterThan(n.y);
      const bar = await nav.boundingBox();
      if (!bar) throw new Error("메뉴가 없어요");
      expect(a.y + a.height).toBeLessThanOrEqual(bar.y);
      expect(a.y + a.height).toBeGreaterThan(bar.y - 40);
    }
    await noSideScroll(page);
    await shot(page, `r-${size.name}-item`);

    // 공간 화면도 넓어져 가로로 넘치지 않음
    await page.goto("/");
    await page.getByRole("link", { name: /내 공간.*친구·모임/ }).click();
    await expect(page.getByRole("link", { name: "새 앱 만들기" }).first()).toBeVisible();
    await noSideScroll(page);
    await shot(page, `r-${size.name}-space`);
  });
}
