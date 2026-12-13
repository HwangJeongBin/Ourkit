import type { AppSummary, AppTheme, EngineId } from "@ourkit/schema";

/**
 * 공간 화면의 앱 아이콘·타일 바탕색(시안: 공간 화면 다시 그리기, 2026-12-13).
 * 앱 테마 프리셋마다 옅은 색 하나. 아이콘 고르기에서도 같은 색을 씁니다.
 */
export const APP_TINT: Record<AppTheme["preset"], string> = {
  cream: "#F6EDE2",
  blossom: "#FDE8EE",
  mint: "#DFF4E7",
  sky: "#E3F0FF",
  lemon: "#FFF3C4",
  lavender: "#ECE6FF",
  peach: "#FFE6DA",
  night: "#E4E2F0",
};

/** 테마가 없는 앱(예전 앱)의 엔진별 기본 이모지 */
const ENGINE_EMOJI: Record<EngineId, string> = {
  qna: "💬",
  checklist: "✅",
  quiz: "🧠",
  message: "💌",
  html: "✨",
};

/** 앱 아이콘에 쓸 이모지와 바탕색. 깜짝 주인공에게는 선물 상자만. */
export function appTint(app: AppSummary): { emoji: string; bg: string } {
  if (app.surprise?.forMe) return { emoji: "🎁", bg: APP_TINT.lemon };
  const t = app.theme;
  return {
    emoji: t?.emoji || ENGINE_EMOJI[app.engine],
    bg: APP_TINT[t?.preset ?? "cream"] ?? APP_TINT.cream,
  };
}
