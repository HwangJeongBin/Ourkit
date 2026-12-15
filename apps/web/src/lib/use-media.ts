import { useSyncExternalStore } from "react";

/**
 * 미디어 쿼리가 맞는지(화면 폭 등). CSS 만으로 순서를 바꾸기 어려울 때만 씁니다.
 * 예: 스토어는 패드(768~)부터 머리와 오늘의 추천을 한 줄에 둠(결정 2026-12-15).
 */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia?.(query);
      m?.addEventListener("change", cb);
      return () => m?.removeEventListener("change", cb);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

/** 패드(md, 768px)부터. Tailwind md: 와 같은 기준 */
export const MD_UP = "(min-width: 768px)";
