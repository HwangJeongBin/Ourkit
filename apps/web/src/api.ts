import { type ApiFailInfo, createOurkitClient } from "@ourkit/client";
import { IS_APP } from "./lib/native";
import { participantHeader, sessionToken } from "./lib/session";

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? "http://localhost:8787";
/** HTML 앱 실행 칸(/run/h)을 내보내는 웹 주소. 웹은 지금 주소, 앱은 운영 웹 주소 */
export const WEB_ORIGIN: string = import.meta.env.VITE_WEB_ORIGIN ?? "";
/** 직접 만든 앱 실행 칸(/run/h)만 내보내는 별도 주소(4-4). 비우면 화면 주소(웹은 지금 주소, 앱은 WEB_ORIGIN) */
export const RUN_ORIGIN: string = import.meta.env.VITE_RUN_ORIGIN ?? "";
export const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === "1";

let failListener: ((info: ApiFailInfo) => void) | null = null;
/** 요청 실패를 사용 기록(api_fail)으로 남기는 곳을 연결합니다(lib/track.ts). */
export const setApiFailListener = (fn: (info: ApiFailInfo) => void) => {
  failListener = fn;
};

/** 웹은 httpOnly 세션 쿠키, 앱은 기기 저장소의 Bearer 토큰으로 인증합니다. */
export const api = createOurkitClient({
  baseUrl: API_ORIGIN,
  auth: IS_APP ? { kind: "bearer", getToken: sessionToken } : { kind: "cookie" },
  onFail: (info) => failListener?.(info),
});

/** 링크 참여자: 웹은 참여자 쿠키, 앱은 링크마다 기기에 둔 참여자 토큰(헤더) */
export const linkApi = (token: string) =>
  IS_APP ? api.link(token, participantHeader(token)) : api.link(token);
