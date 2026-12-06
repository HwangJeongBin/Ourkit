/**
 * 이 패키지가 쓰는 fetch의 최소 모양.
 * DOM lib 없이 컴파일하기 위해 직접 정의합니다. 브라우저·React Native·Node 18+ 의 fetch가 모두 만족합니다.
 */
export interface FetchResponseLike {
  readonly ok: boolean;
  readonly status: number;
  text(): Promise<string>;
  /** 사진처럼 바이트로 받을 때만 씁니다(브라우저·RN·Node fetch 모두 있음). */
  arrayBuffer?(): Promise<ArrayBuffer>;
  readonly headers?: { get(name: string): string | null };
}

export interface FetchInitLike {
  method: string;
  headers: Record<string, string>;
  /** JSON 문자열, 또는 사진 바이트 */
  body?: string | Uint8Array;
  credentials?: "include" | "omit" | "same-origin";
  /** 페이지가 닫혀도 끝까지 보냄(브라우저 fetch). 본문은 64KB 이하만 됩니다. */
  keepalive?: boolean;
}

export type FetchLike = (url: string, init: FetchInitLike) => Promise<FetchResponseLike>;
