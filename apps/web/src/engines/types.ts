import type { AppDataApi } from "@ourkit/client";
import type { LinkVisibility } from "@ourkit/schema";

export type { AppDataApi };

/** 엔진 화면을 보고 있는 사람 */
export interface Viewer {
  kind: "member" | "participant" | "preview";
  /** 만든 사람·편집자(남의 기록도 지울 수 있음). 미리보기에서는 true. */
  canManage: boolean;
  /** 링크 참여자일 때 공개 범위 */
  visibility: LinkVisibility | null;
}

export interface RunnerProps {
  title: string;
  /** 서버가 검증해 저장한 설정(엔진이 다시 파싱해 씁니다) */
  config: unknown;
  data: AppDataApi;
  viewer: Viewer;
}
