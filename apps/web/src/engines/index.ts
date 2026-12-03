import { AppTheme, type EngineId } from "@ourkit/schema";
import type { ComponentType } from "react";
import { QnaRunner } from "./qna/runner";
import type { RunnerProps } from "./types";

/** 엔진별 실행 화면. 4단계에서 체크리스트·퀴즈·메시지가 더해집니다. */
export const RUNNERS: Partial<Record<EngineId, ComponentType<RunnerProps>>> = {
  qna: QnaRunner,
};

export const ENGINE_LABEL: Record<EngineId, string> = {
  qna: "질문·답변",
  checklist: "체크리스트",
  quiz: "퀴즈",
  message: "메시지 모으기",
};

/** 설정에 들어 있는 테마(없거나 형식이 틀리면 null) */
export function themeOf(config: unknown): AppTheme | null {
  const r = AppTheme.safeParse((config as { theme?: unknown } | null)?.theme);
  return r.success ? r.data : null;
}
