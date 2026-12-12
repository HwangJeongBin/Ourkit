import { type TrackedEvent, errorSig } from "@ourkit/schema";
import { useEffect } from "react";
import { api, setApiFailListener } from "../api";
import { IS_APP } from "./native";
import {
  type TrackContext,
  apiRoute,
  createScreenTracker,
  createTracker,
  screenName,
} from "./track-core";

/**
 * 화면의 사용 기록(설계 docs/usage-logging-design.md). 쓰는 곳에서는 track() 만 부르면 됩니다.
 * '내 정보'에서 끄면 이 기기에서는 아무것도 보내지 않습니다(결정 2026-12-11).
 */

const OFF_KEY = "ourkit.track.off";
const FLUSH_MS = 10_000;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function trackingEnabled(): boolean {
  return storage()?.getItem(OFF_KEY) !== "1";
}

export function setTrackingEnabled(on: boolean) {
  if (on) storage()?.removeItem(OFF_KEY);
  else {
    storage()?.setItem(OFF_KEY, "1");
    tracker.clear();
  }
}

function newVisitId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function platform() {
  if (!IS_APP) return "web" as const;
  return /android/i.test(navigator.userAgent) ? ("android" as const) : ("ios" as const);
}

/** 어느 기기·어느 버전인지(사용 기록과 오류 알리기에 함께 씀) */
export const CLIENT = {
  platform: platform(),
  appVer: String(import.meta.env.VITE_APP_VER ?? "dev").slice(0, 20),
};

const tracker = createTracker({
  send: (batch, keepalive) => api.events.send(batch, { keepalive }),
  now: () => performance.now(),
  enabled: trackingEnabled,
  visitId: newVisitId(),
  ...CLIENT,
});

const screens = createScreenTracker(tracker, () => performance.now());

export function track(ev: TrackedEvent, ctx?: TrackContext, agoMs?: number) {
  tracker.track(ev, ctx, agoMs);
}

/** 모인 기록을 바로 보냅니다(화면을 떠나는 순간처럼 사라질 수 있을 때 keepalive) */
export function flushTracking(keepalive = false) {
  tracker.flush(keepalive);
}

/** 지금 보고 있는 화면 이름(기록용) */
export const currentScreen = () => screens.current() ?? "unknown";

/** 라우터 화면이 바뀔 때마다 screen_view / screen_leave */
export function useScreenTracking(route: string | null) {
  useEffect(() => {
    if (route) screens.enter(screenName(route));
  }, [route]);
}

let started = false;

/** 앱을 띄울 때 한 번: 10초마다 보내기, 떠날 때 보내기, 요청 실패·화면 오류 기록 */
export function startTracking() {
  if (started || typeof window === "undefined") return;
  started = true;

  window.setInterval(() => tracker.flush(), FLUSH_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") screens.hidden();
    else screens.visible();
  });
  window.addEventListener("pagehide", () => screens.closing());

  setApiFailListener((f) => {
    const route = apiRoute(f.path);
    // 기록 보내기 자체의 실패, 로그인 전 /me 확인(401)은 남기지 않음
    if (route === "/events" || (route === "/me" && f.status === 401)) return;
    track({
      name: "api_fail",
      props: {
        route,
        status: f.status,
        network: f.status === 0,
        ...(/^[a-z][a-z0-9_-]{0,39}$/.test(f.code) && f.status !== 0 && { code: f.code }),
      },
    });
  });

  window.addEventListener("error", (e) => {
    track({
      name: "client_error",
      props: { where: currentScreen(), kind: "error", sig: errorSig(String(e.message ?? "")) },
    });
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r: unknown = e.reason;
    const msg = r instanceof Error ? r.message : String(r);
    track({
      name: "client_error",
      props: { where: currentScreen(), kind: "rejection", sig: errorSig(msg) },
    });
  });
}
