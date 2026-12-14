import { expect, test } from "@playwright/test";
import { devLogin, shot } from "./helpers";

test.use({ viewport: { width: 360, height: 740 } });

/** 홈(다시 그리기, 2026-12-13): 인사·공간 타일·새 공간 창(이름 추천)·추천 앱은 스토어로·하단 탭 */
test("홈 타일과 새 공간 창, 추천 앱은 맞는 공간으로 바로 가거나 그 종류로 새 공간부터", async ({
  page,
}) => {
  await devLogin(page, "홈민지");
  await expect(page.getByText("홈민지님, 오늘은 뭘 같이 해 볼까요?")).toBeVisible();
  // 하단 탭: 내 공간이 켜져 있고, 내 정보·스토어로 감(결정 2026-12-14)
  const tabs = page.getByRole("navigation", { name: "주요 메뉴" });
  await expect(tabs.getByRole("link", { name: "내 공간" })).toHaveAttribute("aria-current", "page");
  const groups = page.getByRole("region", { name: "함께 쓰는 공간" });
  await expect(
    groups.getByRole("link", { name: /내 공간.*친구·모임 · 1명 · 앱 0개/ }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "공개 공간" })).toContainText("공개 공간 만들기");
  await shot(page, "home-spaces");

  // 새 공간 창: 종류를 고르면 첫 추천 이름이 들어가고, 직접 적은 이름은 종류를 바꿔도 그대로
  await page.getByRole("button", { name: "새 공간 만들기" }).click();
  const sheet = page.getByRole("alertdialog", { name: "새 공간 만들기" });
  await expect(sheet).toBeVisible();
  const name = sheet.getByLabel("새 공간 이름");
  await expect(sheet.getByRole("button", { name: "만들기", exact: true })).toBeDisabled();
  await sheet.getByText("가족", { exact: true }).click();
  await expect(name).toHaveValue("우리 집");
  await expect(sheet.getByText("가족끼리 장보기")).toBeVisible();
  await sheet.getByRole("button", { name: "할머니네" }).click();
  await expect(name).toHaveValue("할머니네");
  await sheet.getByText("커플", { exact: true }).click();
  await expect(name).toHaveValue("우리 둘");
  await name.fill("우리만의 방");
  await sheet.getByText("친구·모임", { exact: true }).click();
  await expect(name).toHaveValue("우리만의 방");
  await shot(page, "home-new-space-sheet");
  await sheet.getByRole("button", { name: "닫기" }).click();
  await expect(sheet).toHaveCount(0);

  // 추천 앱은 스토어의 앱 소개로 → 가져오기는 공간 고르기, 커플 공간이 없으면 커플로 골라 둔 새 공간 창
  await page.getByRole("link", { name: /버킷리스트/ }).click();
  await expect(page).toHaveURL(/\/store\/bucket-list$/);
  await expect(page.getByRole("heading", { name: "버킷리스트", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "공간에 가져오기" }).click();
  const pick = page.getByRole("alertdialog", { name: "어느 공간에 넣을까요?" });
  await expect(pick.getByRole("button", { name: /내 공간/ })).toBeVisible();
  await pick.getByRole("button", { name: /새 공간 만들어 넣기/ }).click();
  await expect(sheet.getByRole("radio", { name: /커플/ })).toBeChecked();
  await expect(name).toHaveValue("우리 둘");
  await sheet.getByRole("button", { name: "만들기", exact: true }).click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}\/new\/bucket-list$/);
  await expect(page.getByLabel("제목", { exact: true })).toBeVisible();

  // 내 정보 탭
  await page.goto("/");
  await expect(groups.getByRole("link", { name: /우리 둘.*커플 · 1명/ })).toBeVisible();
  await tabs.getByRole("link", { name: "내 정보" }).click();
  await expect(page).toHaveURL(/\/me$/);
  await expect(tabs.getByRole("link", { name: "내 정보" })).toHaveAttribute("aria-current", "page");
});
