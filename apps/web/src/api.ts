import { createOurkitClient } from "@ourkit/client";

export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ?? "http://localhost:8787";
export const DEV_LOGIN = import.meta.env.VITE_DEV_LOGIN === "1";

/** 웹은 httpOnly 세션 쿠키로 인증합니다. */
export const api = createOurkitClient({ baseUrl: API_ORIGIN, auth: { kind: "cookie" } });
