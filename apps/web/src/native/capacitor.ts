import { SecureStorage } from "@aparajita/capacitor-secure-storage";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Clipboard } from "@capacitor/clipboard";
import { Share } from "@capacitor/share";
import { WEB_ORIGIN } from "../api";
import { parseAppLink } from "../lib/app-links";
import { finishAppLogin, parseAuthReturn } from "../lib/app-login";
import { installNative } from "../lib/native";
import { SESSION_EVENT } from "../lib/session";
import { navigate } from "../router";
import { startPush } from "./push";

/**
 * 앱 빌드에서만 불러오는 Capacitor 연결(4-2). 웹 번들에는 들어가지 않습니다.
 * - 토큰: 기기의 안전한 저장소 / 공유: 휴대폰 공유 시트 / 로그인: 시스템 브라우저 → ourkit://auth 복귀
 * - Android 뒤로 가기: 앱 안 이전 화면, 더 없으면 앱 닫기
 */
export async function startNative() {
  await SecureStorage.setKeyPrefix("ourkit_");
  installNative({
    secure: {
      get: (k) => SecureStorage.getItem(k),
      set: (k, v) => SecureStorage.setItem(k, v),
      remove: (k) => SecureStorage.removeItem(k),
    },
    async share(url, title) {
      try {
        await Share.share({ url, title, dialogTitle: title });
        return true;
      } catch (e) {
        // 사용자가 공유 창을 그냥 닫은 경우
        return /cancel/i.test(String((e as Error)?.message ?? e));
      }
    },
    clipboard: {
      async read() {
        const r = await Clipboard.read().catch((e) => {
          // 클립보드가 비었으면 Android 가 거절함 → 빈 글로
          if (/no data/i.test(String((e as Error)?.message ?? e))) return null;
          throw e;
        });
        if (!r) return "";
        // 글이 아닌 것(그림 등)이 복사돼 있으면 붙여 넣을 코드가 없는 것으로
        return r.type?.startsWith("text") === false ? "" : (r.value ?? "");
      },
      write: (text) => Clipboard.write({ string: text }),
    },
    openBrowser: (url) => Browser.open({ url }),
    push: await startPush(),
  });

  const seen = new Set<string>();
  async function onOpenUrl(url: string) {
    // 본 주소의 초대·공유·앱 링크(앱 링크, 4-4): 같은 화면을 앱 안에서 엶
    const path = parseAppLink(url, WEB_ORIGIN);
    if (path) {
      navigate(path);
      return;
    }
    const r = parseAuthReturn(url);
    if (!r || seen.has(url)) return;
    seen.add(url);
    await Browser.close().catch(() => {});
    const error = await finishAppLogin(r);
    if (error) {
      navigate(`/login?next=${encodeURIComponent(r.next)}&error=${encodeURIComponent(error)}`, {
        replace: true,
      });
      return;
    }
    window.dispatchEvent(new Event(SESSION_EVENT));
    navigate(r.next, { replace: true });
  }

  await App.addListener("appUrlOpen", ({ url }) => void onOpenUrl(url));
  await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else void App.exitApp();
  });
  // 앱이 꺼져 있다가 ourkit://auth 나 앱 링크로 켜진 경우
  const launch = await App.getLaunchUrl();
  if (launch?.url) await onOpenUrl(launch.url);
}
