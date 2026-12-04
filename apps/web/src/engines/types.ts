import type { AppDataApi } from "@ourkit/client";
import type { AppTheme, LinkLevel, LinkVisibility } from "@ourkit/schema";
import type { ComponentType } from "react";
import type { MemoryDataOptions } from "./memory-data";

export type { AppDataApi };

/** 엔진 화면을 보고 있는 사람 */
export interface Viewer {
  kind: "member" | "participant" | "preview";
  /** 만든 사람·편집자(남의 기록도 지울 수 있음). 미리보기에서는 true. */
  canManage: boolean;
  /** 링크 참여자일 때 공개 범위 */
  visibility: LinkVisibility | null;
  /** 링크 참여자일 때 권한 단계(체크리스트). 그 밖에는 null */
  level: LinkLevel | null;
}

export interface RunnerProps {
  title: string;
  /** 서버가 검증해 저장한 설정(엔진이 다시 파싱해 씁니다) */
  config: unknown;
  data: AppDataApi;
  viewer: Viewer;
}

type Json = Record<string, unknown>;

/** 편집기가 다루는 값. 엔진마다 config·privateConfig 모양이 다릅니다. */
export interface EngineDraft<
  C extends { theme: AppTheme } = { theme: AppTheme } & Json,
  P = unknown,
> {
  title: string;
  config: C;
  /** 퀴즈 정답처럼 만든 사람·편집자만 보는 설정. 없는 엔진은 null */
  privateConfig: P;
  /** 앱을 처음 만들 때 함께 넣을 기록(체크리스트의 처음 항목). 고칠 때는 null */
  seed: Record<string, Json[]> | null;
}

/** 템플릿이나 저장된 앱에서 읽어 온 원본 */
export interface DraftSource {
  title: string;
  config: unknown;
  privateConfig: unknown;
  seed: Record<string, Json[]> | null;
}

export interface EditorProps<D extends EngineDraft = EngineDraft> {
  value: D;
  onChange: (v: D) => void;
  /** 새로 만들기 / 고치기(고칠 때는 처음 기록을 편집하지 않음) */
  mode: "create" | "edit";
}

/** 엔진별 화면 묶음. 편집 화면(screens/editor.tsx)과 실행 화면이 이것만 보고 동작합니다. */
export interface EngineUi<D extends EngineDraft = EngineDraft> {
  Runner: ComponentType<RunnerProps>;
  Editor: ComponentType<EditorProps<D>>;
  /** 원본을 편집기 값으로(형식이 틀리면 예외) */
  toDraft(src: DraftSource): D;
  /** 저장 전 검사. 문제가 없으면 null */
  validate(d: D): string | null;
  /** 저장할 때 보낼 값 */
  toBody(
    d: D,
    mode: "create" | "edit",
  ): { config: Json; privateConfig?: Json; seed?: Record<string, Json[]> };
  /** 미리보기 데이터(서버 처리 흉내·처음 기록) */
  preview?(d: D): Pick<MemoryDataOptions, "hooks" | "seed">;
  /** 링크 참여 화면에서 공개 범위를 알려 주는 문장. 공개 범위와 상관없이 모두 보이는 엔진은 null */
  privacy: { group: string; public: string } | null;
}
