/**
 * 스토어 앱 첫 화면 찍기(설계 docs/store-stage2-design.md 6장).
 * 운영(Workers)에서는 Browser Run 바인딩의 quickAction("screenshot")을 씁니다(무료 플랜 하루 10분).
 * 개발·테스트에는 없고(null), 그러면 썸네일 없이 이모지 카드로 게시합니다.
 */
export interface Shooter {
  /** 주소를 열어 찍은 JPEG. 실패하면 null(한도·시간 초과 등) */
  shoot(url: string): Promise<Uint8Array | null>;
}

/** 스토어 카드 썸네일 크기(apps/web store-parts 의 THUMB_W·THUMB_H 와 같음) */
export const SHOT_W = 360;
export const SHOT_H = 520;
/** 썸네일 한 장 최대 크기. 넘으면 버립니다(KV 값 한도보다 훨씬 작게). */
export const SHOT_MAX_BYTES = 400 * 1024;

/** Browser Run 바인딩의 필요한 부분만 */
export interface BrowserRunLike {
  quickAction(action: "screenshot", options: Record<string, unknown>): Promise<Response>;
}

export function browserRunShooter(browser: BrowserRunLike): Shooter {
  return {
    async shoot(url) {
      try {
        const res = await browser.quickAction("screenshot", {
          url,
          viewport: { width: SHOT_W, height: SHOT_H, deviceScaleFactor: 2, isMobile: true },
          gotoOptions: { waitUntil: "networkidle0", timeout: 20_000 },
          // 화면이 앱을 띄웠다고 표시한 뒤(아래 data-shot-ready), 그림·글꼴이 자리 잡을 시간을 조금 줍니다.
          waitForSelector: { selector: "[data-shot-ready]", timeout: 15_000 },
          waitForTimeout: 1500,
          screenshotOptions: { type: "jpeg", quality: 78 },
        });
        if (!res.ok) {
          console.warn(`[shooter] 응답 ${res.status}`);
          return null;
        }
        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength === 0 || bytes.byteLength > SHOT_MAX_BYTES) return null;
        return bytes;
      } catch (e) {
        console.warn("[shooter] 찍기 실패", e instanceof Error ? e.message : e);
        return null;
      }
    },
  };
}
