import { Capacitor } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { api } from "../api";
import { notePushOpen } from "../lib/app-track";
import type { PushBridge, PushPermission } from "../lib/native";
import { SESSION_EVENT, sessionToken } from "../lib/session";
import { navigate } from "../router";

/**
 * 휴대폰 알림(4-3). 앱을 처음 켤 때 권한을 묻지 않고, 공간 화면의 "알림 받기"를 눌렀을 때만 묻습니다.
 * 권한이 이미 있으면 켤 때·로그인할 때마다 기기를 다시 등록합니다(토큰이 바뀔 수 있고, 로그아웃하면 서버가 지움).
 * Firebase 설정(google-services.json) 없이 만든 앱은 VITE_PUSH 가 꺼져 있어 알림 기능 없이 돌아갑니다.
 */
const PUSH_ON = import.meta.env.VITE_PUSH === "1";
/** 알림을 누르면 열 수 있는 곳: 앱(/a/…)·공간(/s/…) 화면뿐 */
const SAFE_PATH = /^\/[as]\/[0-9a-f-]{36}$/i;

const toPermission = (p: string): PushPermission =>
  p === "granted" ? "granted" : p === "denied" ? "denied" : "prompt";

export async function startPush(): Promise<PushBridge | null> {
  if (!PUSH_ON) return null;
  const platform = Capacitor.getPlatform() === "ios" ? "ios" : "android";

  await PushNotifications.addListener("registration", ({ value }) => {
    void (async () => {
      if (!(await sessionToken())) return;
      await api.push.register({ token: value, platform }).catch(() => {});
    })();
  });
  await PushNotifications.addListener("registrationError", (e) => {
    console.warn("[push] 기기 등록 실패", e.error);
  });
  await PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const data = notification.data as { path?: unknown; kind?: unknown } | undefined;
    const path = data?.path;
    if (typeof path === "string" && SAFE_PATH.test(path)) {
      notePushOpen(path, data?.kind);
      navigate(path);
    }
  });

  const permission = async () => toPermission((await PushNotifications.checkPermissions()).receive);
  const registerIfAllowed = async () => {
    if ((await permission()) === "granted" && (await sessionToken())) {
      await PushNotifications.register();
    }
  };
  window.addEventListener(SESSION_EVENT, () => void registerIfAllowed().catch(() => {}));
  void registerIfAllowed().catch(() => {});

  return {
    permission,
    async enable() {
      const p = toPermission((await PushNotifications.requestPermissions()).receive);
      if (p === "granted") await PushNotifications.register();
      return p;
    },
  };
}
