import type { AppTheme } from "@ourkit/schema";
import { BASE_THEME, themeVars } from "@ourkit/tokens";
import { useEffect } from "react";

/** 문서 전체(포털로 뜨는 확인 창 포함)에 테마 CSS 변수를 입힙니다. */
export function applyTheme(preset: string, accent: string) {
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(themeVars(preset, accent))) root.setProperty(k, v);
}

export const applyBaseTheme = () => applyTheme(BASE_THEME.theme, BASE_THEME.accent);

/** 앱 화면에 있는 동안 그 앱의 테마를 쓰고, 벗어나면 기본 테마로 돌아갑니다. */
export function useAppTheme(theme: Pick<AppTheme, "preset" | "accent"> | null | undefined) {
  const preset = theme?.preset;
  const accent = theme?.accent;
  useEffect(() => {
    if (!preset || !accent) return;
    applyTheme(preset, accent);
    return applyBaseTheme;
  }, [preset, accent]);
}
