import type { Route } from "../router";

/**
 * 하단 탭과 탭마다 마지막에 보던 화면(결정 2026-12-15).
 * - 탭은 둘러보는 화면에만 뜸: 앱 실행·만들기·고치기·링크·로그인 화면은 탭이 없음(tabOf 가 null).
 * - 공간에서 스토어로 앱을 고르러 간 길(?space=)은 '내 공간' 흐름으로 침.
 * - 다른 탭을 누르면 그 탭에서 마지막에 보던 화면으로, 지금 탭을 한 번 더 누르면 그 탭의 첫 화면으로.
 * - 기억은 앱이 켜져 있는 동안만(서버·저장소에 남기지 않음). 껐다 켜면 홈부터.
 */
export type Tab = "home" | "store" | "account";

export const TAB_ROOT: Record<Tab, string> = { home: "/", store: "/store", account: "/me" };

export function tabOf(route: Route): Tab | null {
  switch (route.name) {
    case "home":
    case "space":
    case "templates":
      return "home";
    case "store":
    case "storeItem":
      return route.spaceId ? "home" : "store";
    case "account":
    case "myStore":
      return "account";
    default:
      return null;
  }
}

const last = new Map<Tab, string>();

/** 탭이 있는 화면에 올 때마다 그 탭의 마지막 화면으로 적어 둡니다. */
export function rememberTab(route: Route, path: string) {
  const t = tabOf(route);
  if (t) last.set(t, path);
}

/** 탭을 눌렀을 때 갈 곳 */
export function tabTarget(tab: Tab, current: Tab | null): string {
  if (tab === current) return TAB_ROOT[tab];
  return last.get(tab) ?? TAB_ROOT[tab];
}

/** 로그아웃·탈퇴했을 때, 기억한 공간이 없어졌을 때 */
export function forgetTabs(tab?: Tab) {
  if (tab) last.delete(tab);
  else last.clear();
}

/** 탭을 눌러 온 화면인지(history.state 에 표시). 기억한 공간이 사라졌으면 홈으로 보낼 때 씁니다. */
export function cameByTab(): boolean {
  const s: unknown = window.history.state;
  return typeof s === "object" && s !== null && (s as { tab?: unknown }).tab === true;
}
