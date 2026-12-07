import { APP_AUTH_URL } from "@ourkit/schema";
import { api } from "../api";
import { native } from "./native";
import { saveSessionToken } from "./session";

/**
 * 앱 카카오 로그인(4-2, decisions 2026-12-07).
 * 1) verifier 를 만들어 기기 저장소에 두고, challenge(SHA-256)만 실어 시스템 브라우저로 카카오 로그인을 엽니다.
 * 2) 서버가 ourkit://auth?ticket=…&next=… 로 앱을 부르면, 표 + verifier 를 Bearer 토큰으로 바꿉니다.
 * 표를 다른 앱이 가로채도 verifier 가 없어 쓸 수 없습니다.
 */
const VERIFIER_KEY = "login-verifier";

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function pkcePair(random: Uint8Array = crypto.getRandomValues(new Uint8Array(32))) {
  const verifier = base64url(random);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

/** 같은 앱 안 경로만(그 밖은 홈으로) */
export function safeAppNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  return next;
}

export type AuthReturn =
  | { kind: "ticket"; ticket: string; next: string }
  | { kind: "error"; error: string; next: string };

/** ourkit://auth?… 주소를 읽습니다. 우리 주소가 아니면 null */
export function parseAuthReturn(url: string): AuthReturn | null {
  if (!url.startsWith(`${APP_AUTH_URL}?`)) return null;
  const q = new URLSearchParams(url.slice(APP_AUTH_URL.length + 1));
  const next = safeAppNext(q.get("next"));
  const ticket = q.get("ticket");
  if (ticket) return { kind: "ticket", ticket, next };
  return { kind: "error", error: q.get("error") || "kakao_failed", next };
}

export async function startAppLogin(next: string): Promise<void> {
  const n = native();
  if (!n) return;
  const { verifier, challenge } = await pkcePair();
  await n.secure.set(VERIFIER_KEY, verifier);
  await n.openBrowser(api.auth.kakaoStartUrl({ next, appChallenge: challenge }));
}

/** 표를 토큰으로 바꿉니다. 실패하면 로그인 화면에 보여 줄 error 값 */
export async function finishAppLogin(r: AuthReturn): Promise<string | null> {
  if (r.kind === "error") return r.error;
  const n = native();
  const verifier = await n?.secure.get(VERIFIER_KEY);
  if (!n || !verifier) return "kakao_failed";
  try {
    const res = await api.auth.appLogin({ ticket: r.ticket, verifier });
    if (!res.sessionToken) return "kakao_failed";
    await saveSessionToken(res.sessionToken);
    return null;
  } catch {
    return "kakao_failed";
  } finally {
    await n.secure.remove(VERIFIER_KEY);
  }
}
