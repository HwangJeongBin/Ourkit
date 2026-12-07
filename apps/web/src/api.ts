import { createOurkitClient } from "@ourkit/client";
import { IS_APP } from "./lib/native";
import { participantHeader, sessionToken } from "./lib/session";

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? "http://localhost:8787";
/** HTML 앱 실행 칸(/run/h)을 내보내는 웹 주소. 웹은 지금 주소, 앱은 운영 웹 주소 */
export const WEB_ORIGIN: string = import.meta.env.VITE_WEB_ORIGIN ?? "";
export const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === "1";

/** 웹은 httpOnly 세션 쿠키, 앱은 기기 저장소의 Bearer 토큰으로 인증합니다. */
export const api = createOurkitClient({
  baseUrl: API_ORIGIN,
  auth: IS_APP ? { kind: "bearer", getToken: sessionToken } : { kind: "cookie" },
});

/** 링크 참여자: 웹은 참여자 쿠키, 앱은 링크마다 기기에 둔 참여자 토큰(헤더) */
export const linkApi = (token: string) =>
  IS_APP ? api.link(token, participantHeader(token)) : api.link(token);
