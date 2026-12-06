/**
 * 이 패키지가 쓰는 fetch의 최소 모양.
 * DOM lib 없이 컴파일하기 위해 직접 정의합니다. 브라우저·React Native·Node 18+ 의 fetch가 모두 만족합니다.
 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
}

export interface FetchInitLike {
  method: string;
  headers: Record<string, string>;
  body?: string;
  credentials?: "include" | "omit" | "same-origin";
  /** 페이지가 닫혀도 끝까지 보냄(브라우저 fetch). 본문은 64KB 이하만 됩니다. */
  keepalive?: boolean;
}

export type FetchLike = (url: string, init: FetchInitLike) => Promise<FetchResponseLike>;
