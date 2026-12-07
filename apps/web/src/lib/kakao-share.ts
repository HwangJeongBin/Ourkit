import { IS_APP } from "./native";

/**
 * 카카오톡 공유(Kakao JavaScript SDK).
 * - 카카오 JavaScript 키(VITE_KAKAO_JS_KEY)가 있을 때만 버튼을 보여 줍니다.
 *   이 키는 원래 화면 코드에 들어가는 공개 키이고, 카카오 콘솔에 등록한 도메인에서만 동작합니다.
 * - sendScrap: 카카오가 링크 주소의 OG 태그(제목·설명·이미지)를 읽어 카드로 보냅니다.
 *   그래서 카카오톡에 링크를 붙여 넣었을 때와 같은 미리보기가 나갑니다.
 * - SDK 는 공유 화면에 들어왔을 때만 미리 불러옵니다(누른 순간 바로 열리도록).
 */

export const KAKAO_SDK = {
  src: "https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js",
  integrity: "sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj",
} as const;

interface KakaoSdk {
  init(key: string): void;
  isInitialized(): boolean;
  Share: { sendScrap(opts: { requestUrl: string }): void };
}

declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

function jsKey(): string {
  return (import.meta.env.VITE_KAKAO_JS_KEY ?? "").trim();
}

export function kakaoShareEnabled(): boolean {
  // 앱은 카카오 JS SDK(등록된 웹 도메인 전용) 대신 휴대폰 공유 시트로 카카오톡에 보냅니다.
  if (IS_APP) return false;
  return jsKey() !== "";
}

let loading: Promise<KakaoSdk> | null = null;

/** SDK 를 한 번만 불러오고 초기화합니다. 실패하면 다음에 다시 시도합니다. */
export function loadKakao(): Promise<KakaoSdk> {
  if (!loading) {
    loading = new Promise<KakaoSdk>((resolve, reject) => {
      const ready = () => {
        const k = window.Kakao;
        if (!k) return reject(new Error("Kakao SDK 없음"));
        if (!k.isInitialized()) k.init(jsKey());
        resolve(k);
      };
      if (window.Kakao) return ready();
      const s = document.createElement("script");
      s.src = KAKAO_SDK.src;
      s.integrity = KAKAO_SDK.integrity;
      s.crossOrigin = "anonymous";
      s.async = true;
      s.onload = ready;
      s.onerror = () => reject(new Error("Kakao SDK 불러오기 실패"));
      document.head.appendChild(s);
    }).catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

/** 카카오톡 공유 창을 엽니다. 못 열면 false(호출한 쪽에서 안내) */
export async function kakaoShare(url: string): Promise<boolean> {
  if (!kakaoShareEnabled()) return false;
  try {
    const k = await loadKakao();
    k.Share.sendScrap({ requestUrl: url });
    return true;
  } catch {
    return false;
  }
}

/** 테스트용: 불러오기 상태 초기화 */
export function resetKakaoForTest() {
  loading = null;
}
