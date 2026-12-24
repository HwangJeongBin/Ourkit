import {
  AdminStoreFilter,
  FeedbackKind,
  StoreFilter,
  StoreSort,
  templateFixable,
} from "@ourkit/schema";
import { type AnchorHTMLAttributes, createElement, useEffect, useState } from "react";

export type FeedbackVia = "app" | "store";

/** '템플릿 고쳐 주세요' 의견 화면 주소. 다 보내면 온 곳(공간 앱 목록·스토어 앱 소개)으로 돌아갑니다. */
export function fixFeedbackUrl(templateId: string, via: FeedbackVia, spaceId: string | null) {
  const q = new URLSearchParams({ type: "fix", template: templateId, from: via });
  if (spaceId) q.set("space", spaceId);
  return `/me/feedback?${q}`;
}

/**
 * 작은 자체 라우터. 경로가 몇 개뿐이라 라이브러리 없이 둡니다.
 * 경로 형식(/i, /l, /s, /a)은 packages/schema 의 고정 URL 계약을 따르고,
 * /run/... 은 앱 WebView 가 셸 없이 엔진 화면만 띄우는 내부 경로입니다.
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

export function navigate(to: string, opts: { replace?: boolean; state?: unknown } = {}) {
  const state = opts.state ?? null;
  if (opts.replace) window.history.replaceState(state, "", to);
  else window.history.pushState(state, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** 새로고침 없이 이동하는 링크. 새 탭 열기(ctrl·cmd 클릭)는 브라우저에 맡깁니다. */
export function Link(props: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string }) {
  const { to, onClick, ...rest } = props;
  return createElement("a", {
    ...rest,
    href: to,
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => {
      onClick?.(e);
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      navigate(to);
    },
  });
}

export type Route =
  | { name: "home" }
  | { name: "account" }
  | {
      name: "feedback";
      kind: FeedbackKind | null;
      spaceId: string | null;
      /** '템플릿 고쳐 주세요'로 들어올 때 그 템플릿과 온 곳(앱 메뉴·스토어 앱 소개) */
      templateId: string | null;
      via: FeedbackVia | null;
    }
  | { name: "login"; next: string; error: string | null }
  | { name: "invite"; token: string }
  | { name: "space"; spaceId: string }
  /** 새 앱 만들기. sort 는 스토어와 같은 정렬(결정 2026-12-14) */
  | { name: "templates"; spaceId: string; sort: StoreSort }
  | { name: "newApp"; spaceId: string; templateId: string }
  | { name: "makeApp"; spaceId: string }
  | { name: "app"; appId: string; standalone: boolean }
  | { name: "editApp"; appId: string }
  | { name: "share"; appId: string }
  | { name: "link"; token: string; standalone: boolean }
  | { name: "publicPage"; token: string }
  | { name: "privacy" }
  /** 로그인 없이 대표 앱을 눌러 보는 체험 화면(포트폴리오·소개 링크용) */
  | { name: "demo" }
  /** 스토어(결정 2026-12-14). space 가 있으면 그 공간에 넣을 앱을 고르는 중 */
  | {
      name: "store";
      /** 분류 칩(공간 종류) 또는 '게임' */
      category: StoreFilter | null;
      sort: StoreSort;
      spaceId: string | null;
    }
  | { name: "storeItem"; templateId: string; spaceId: string | null }
  /** 내 정보 > 스토어에 올린 앱(스토어 2단계) */
  | { name: "myStore" }
  /** 스토어에 올리기 신청(app 이 없으면 내 앱 고르기부터) */
  | { name: "storeSubmit"; appId: string | null }
  /** 운영자 스토어 검수함(서버가 운영자만 들여보냄) */
  | { name: "adminStore"; filter: AdminStoreFilter }
  | { name: "adminStoreItem"; id: string }
  /** 스토어 썸네일 찍기용(머리 없이 앱 첫 화면만) */
  | { name: "shot"; templateId: string }
  | { name: "notFound" };

export function matchRoute(pathWithSearch: string): Route {
  const url = new URL(pathWithSearch, "http://x");
  const p = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
  const [a, b, c, d] = p;
  const n = p.length;
  if (n === 0) return { name: "home" };
  if (a === "me" && n === 1) return { name: "account" };
  if (a === "me" && b === "feedback" && n === 2) {
    const kind = FeedbackKind.safeParse(url.searchParams.get("type"));
    const templateId = url.searchParams.get("template");
    const via = url.searchParams.get("from");
    // 고쳐 달라는 요청은 기본 템플릿이 정해져 있을 때만
    const fix = templateFixable(templateId) && (via === "app" || via === "store");
    return {
      name: "feedback",
      kind: fix ? "fix" : kind.success && kind.data !== "fix" ? kind.data : null,
      spaceId: url.searchParams.get("space") || null,
      templateId: fix ? templateId : null,
      via: fix ? (via as FeedbackVia) : null,
    };
  }
  if (a === "me" && b === "store" && n === 2) return { name: "myStore" };
  if (a === "me" && b === "store" && c === "new" && n === 3) {
    return { name: "storeSubmit", appId: url.searchParams.get("app") || null };
  }
  if (a === "privacy" && n === 1) return { name: "privacy" };
  if ((a === "demo" || a === "try") && n === 1) return { name: "demo" };
  if (a === "shot" && b && n === 2) return { name: "shot", templateId: b };
  if (a === "admin" && b === "store") {
    if (n === 2) {
      const f = AdminStoreFilter.safeParse(url.searchParams.get("filter"));
      return { name: "adminStore", filter: f.success ? f.data : "review" };
    }
    if (c && n === 3) return { name: "adminStoreItem", id: c };
  }
  if (a === "store") {
    const spaceId = url.searchParams.get("space") || null;
    if (n === 1) {
      const cat = StoreFilter.safeParse(url.searchParams.get("cat"));
      const sort = StoreSort.safeParse(url.searchParams.get("sort"));
      return {
        name: "store",
        category: cat.success ? cat.data : null,
        sort: sort.success ? sort.data : "popular",
        spaceId,
      };
    }
    if (b && n === 2) return { name: "storeItem", templateId: b, spaceId };
  }
  if (a === "login" && n === 1) {
    return {
      name: "login",
      next: url.searchParams.get("next") ?? "/",
      error: url.searchParams.get("error"),
    };
  }
  if (a === "i" && b && n === 2) return { name: "invite", token: b };
  if (a === "s" && b) {
    if (n === 2) return { name: "space", spaceId: b };
    if (c === "new" && n === 3) {
      const sort = StoreSort.safeParse(url.searchParams.get("sort"));
      return { name: "templates", spaceId: b, sort: sort.success ? sort.data : "popular" };
    }
    if (c === "ai" && n === 3) return { name: "makeApp", spaceId: b };
    if (c === "new" && d && n === 4) return { name: "newApp", spaceId: b, templateId: d };
  }
  if (a === "a" && b) {
    if (n === 2) return { name: "app", appId: b, standalone: false };
    if (c === "edit" && n === 3) return { name: "editApp", appId: b };
    if (c === "share" && n === 3) return { name: "share", appId: b };
  }
  if (a === "l" && b && n === 2) return { name: "link", token: b, standalone: false };
  if (a === "p" && b && n === 2) return { name: "publicPage", token: b };
  if (a === "run" && n === 3 && c) {
    if (b === "a") return { name: "app", appId: c, standalone: true };
    if (b === "l") return { name: "link", token: c, standalone: true };
  }
  return { name: "notFound" };
}
