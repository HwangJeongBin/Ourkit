import { AppTheme, type EngineId } from "@ourkit/schema";
import { checklistUi } from "./checklist";
import { messageUi } from "./message";
import { qnaUi } from "./qna";
import { quizUi } from "./quiz";
import type { EngineDraft, EngineUi } from "./types";

/**
 * 엔진별 화면(실행·편집·미리보기). 4단계에서 체크리스트·퀴즈·메시지가 더해집니다.
 * 엔진마다 편집기 값의 모양이 달라 여기서는 넓은 타입으로 묶습니다.
 */
/** HTML 앱(2단계)은 2-6 에서 별도 실행 화면을 붙입니다. */
export const ENGINE_UI: Partial<Record<EngineId, EngineUi<EngineDraft>>> = {
  qna: qnaUi as unknown as EngineUi<EngineDraft>,
  checklist: checklistUi as unknown as EngineUi<EngineDraft>,
  quiz: quizUi as unknown as EngineUi<EngineDraft>,
  message: messageUi as unknown as EngineUi<EngineDraft>,
};

export const ENGINE_LABEL: Record<EngineId, string> = {
  qna: "질문·답변",
  checklist: "체크리스트",
  quiz: "퀴즈",
  message: "메시지 모으기",
  html: "직접 만든 앱",
};

/** 설정에 들어 있는 테마(없거나 형식이 틀리면 null) */
export function themeOf(config: unknown): AppTheme | null {
  const r = AppTheme.safeParse((config as { theme?: unknown } | null)?.theme);
  return r.success ? r.data : null;
}
