import { ENGINE_CONFIG, type EngineId, type LinkPreview, findTemplate } from "@ourkit/schema";
import type { AppRow } from "./app-access";

const DEFAULT_DESCRIPTION: Record<EngineId, string> = {
  qna: "질문에 답해 주세요!",
  checklist: "함께 체크해요.",
  quiz: "나를 얼마나 알까? 퀴즈를 풀어 보세요.",
  message: "마음을 담아 한마디 남겨 주세요.",
  html: "함께 쓰는 우리만의 앱이에요.",
};

/** 링크 미리보기(OG)와 공개 페이지에 보여 줄 제목·안내 문구·이모지. 기록 내용은 넣지 않습니다. */
export function linkPreviewOf(app: AppRow): LinkPreview {
  const parsed = ENGINE_CONFIG[app.engine].config.safeParse(app.config);
  const config = (parsed.success ? parsed.data : {}) as {
    intro?: string;
    source?: string;
    theme?: { emoji?: string; preset?: string };
  };
  // 기본 템플릿 HTML 앱은 템플릿 소개 문구를 씁니다.
  const tpl = config.source?.startsWith("template:")
    ? findTemplate(config.source.slice("template:".length))
    : undefined;
  return {
    title: app.title,
    description: config.intro?.trim() || tpl?.description || DEFAULT_DESCRIPTION[app.engine],
    emoji: config.theme?.emoji ?? "✨",
    engine: app.engine,
    theme: (config.theme?.preset ?? "cream") as LinkPreview["theme"],
  };
}
