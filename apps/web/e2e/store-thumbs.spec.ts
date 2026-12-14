import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import { devLogin } from "./helpers";

/**
 * 스토어 카드·앱 소개에 쓰는 앱 첫 화면 썸네일(결정 2026-12-14). 판정이 아니라 자료 만들기용입니다.
 *   STORE_THUMBS=1 npx playwright test store-thumbs
 * 결과: apps/web/public/thumbs/<템플릿 id>.jpg (저장소에 커밋, DB 는 쓰지 않음)
 * HTML 앱은 스토어의 '미리 써 보기' 화면, 나머지는 공간에 막 만든 앱 화면을 찍습니다.
 * 템플릿을 더하거나 화면을 바꾸면 다시 찍고 store-parts.tsx 의 THUMB_VER 를 올립니다.
 */
test.skip(!process.env.STORE_THUMBS, "STORE_THUMBS=1 일 때만");
test.use({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "thumbs");
/** 카드(위쪽만 보임)와 앱 소개(휴대폰 틀)에 같이 쓰는 크기 */
const W = 360;
const H = 520;
/** 앱 화면 맨 위 줄(뒤로·고치기·공유·지우기) */
const TOP_BAR = 56;

test("스토어 썸네일", async ({ page }) => {
  test.setTimeout(600_000);
  mkdirSync(out, { recursive: true });
  const apiOrigin = test.info().config.metadata.apiOrigin as string;
  const res = await page.request.get(`${apiOrigin}/v1/templates`);
  const { templates } = (await res.json()) as { templates: { id: string; engine: string }[] };

  await devLogin(page, "민지");
  await page
    .getByRole("link", { name: /내 공간/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/s\/[0-9a-f-]{36}$/);
  const spaceId = new URL(page.url()).pathname.split("/")[2];

  // 화면을 길게 두고 앱 부분만 잘라 냅니다(미리보기 아래 버튼, 앱 화면 위 줄은 빼고).
  await page.setViewportSize({ width: W, height: H + 240 });
  for (const t of templates) {
    const path = join(out, `${t.id}.jpg`);
    let top = TOP_BAR;
    if (t.engine === "html") {
      await page.goto(`/store/${t.id}`);
      await page.getByRole("button", { name: "미리 써 보기" }).click();
      const frame = page.getByRole("region", { name: "미리보기" }).locator("iframe");
      await expect(frame).toBeVisible();
      await page.waitForTimeout(1200);
      const box = await frame.boundingBox();
      if (!box) throw new Error(`${t.id}: 미리보기 칸이 없어요`);
      top = box.y;
    } else {
      await page.goto(`/s/${spaceId}/new/${t.id}`);
      await page.getByRole("button", { name: "저장하고 공간에 올리기" }).click();
      await expect(page).toHaveURL(/\/a\/[0-9a-f-]{36}$/);
      await page.reload(); // "앱을 만들었어요" 알림이 사라지게
      await page.waitForTimeout(800);
    }
    await page.screenshot({
      path,
      type: "jpeg",
      quality: 78,
      clip: { x: 0, y: top, width: W, height: H },
    });
  }
});
