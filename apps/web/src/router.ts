import { useEffect, useState } from "react";

/**
 * 아주 작은 라우터. UI 키트를 고른 뒤 정식 라우터로 바꿉니다.
 * 경로 형식(/i, /l, /s, /a)은 packages/schema 의 고정 URL 계약을 따릅니다.
 */
export function usePath() {
  const [path, setPath] = useState(() => window.location.pathname + window.location.search);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname + window.location.search);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path;
}

export function navigate(to: string) {
  window.history.pushState(null, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export type Route =
  | { name: "home" }
  | { name: "login"; next: string; error: string | null }
  | { name: "invite"; token: string }
  | { name: "space"; spaceId: string }
  | { name: "notFound" };

export function matchRoute(pathWithSearch: string): Route {
  const url = new URL(pathWithSearch, "http://x");
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length === 0) return { name: "home" };
  if (parts[0] === "login" && parts.length === 1) {
    return {
      name: "login",
      next: url.searchParams.get("next") ?? "/",
      error: url.searchParams.get("error"),
    };
  }
  if (parts[0] === "i" && parts[1] && parts.length === 2)
    return { name: "invite", token: parts[1] };
  if (parts[0] === "s" && parts[1] && parts.length === 2)
    return { name: "space", spaceId: parts[1] };
  return { name: "notFound" };
}
