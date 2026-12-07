import { PARTICIPANT_COOKIE, PARTICIPANT_HEADER, SESSION_COOKIE } from "@ourkit/schema";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { HttpError, errors } from "../lib/http";
import type { AppEnv, AuthInfo, Deps } from "../types";
import { findActiveSession } from "./session";

/** Authorization: Bearer 를 먼저 보고, 없으면 세션 쿠키를 봅니다. */
export function readBearer(header: string | undefined): string | null {
  if (!header) return null;
  const m = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return m?.[1] ?? null;
}

/** 앱 화면(Capacitor)에서 온 요청인지. 이 출처의 요청은 쿠키(세션·참여자)를 보지 않습니다. */
export function fromAppOrigin(
  deps: Deps,
  c: { req: { header(name: string): string | undefined } },
) {
  const origin = c.req.header("origin");
  return origin !== undefined && deps.config.appOrigins.includes(origin);
}

/**
 * 링크 참여자 비밀값: 헤더가 있으면 헤더("new" 는 아직 없음), 없으면 이 링크 경로의 쿠키.
 * 앱 화면 출처는 헤더만 씁니다(쿠키는 웹 전용).
 */
export function readParticipantSecret(deps: Deps, c: Context<AppEnv>): string | null {
  const h = c.req.header(PARTICIPANT_HEADER);
  if (h !== undefined) return h === "new" ? null : h;
  if (fromAppOrigin(deps, c)) return null;
  return getCookie(c, PARTICIPANT_COOKIE) ?? null;
}

/**
 * 요청의 인증 정보를 c.var.auth 에 채웁니다. 실패해도 막지 않고 null 로 둡니다.
 * 앱 화면(Capacitor) 출처에서 온 요청은 Bearer 만 봅니다(세션 쿠키는 웹 전용).
 */
export function authenticate(deps: Deps): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    let auth: AuthInfo | null = null;
    const bearer = readBearer(c.req.header("authorization"));
    if (bearer) {
      const s = await findActiveSession(c.var.db, bearer, deps.now());
      if (s) auth = { ...s, via: "bearer" };
    } else if (!fromAppOrigin(deps, c)) {
      const cookie = getCookie(c, SESSION_COOKIE);
      if (cookie) {
        const s = await findActiveSession(c.var.db, cookie, deps.now());
        if (s) auth = { ...s, via: "cookie" };
      }
    }
    c.set("auth", auth);
    await next();
  };
}

/** 로그인이 필요한 라우트에서 씁니다. */
export function requireUser(c: { var: { auth: AuthInfo | null } }): AuthInfo {
  const auth = c.var.auth;
  if (!auth) throw errors.unauthorized();
  return auth;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF 방어. 브라우저가 자동으로 붙이는 것은 쿠키뿐이므로,
 * Bearer 헤더 없이 들어온 상태 변경 요청은 Origin 이 허용 목록에 있어야 합니다.
 * (로그인 전 요청도 포함 — 로그인 CSRF 방지)
 * 링크 참여자 헤더(x-ourkit-participant)도 Bearer 와 같게 봅니다: 사용자 지정 헤더는
 * CORS 사전 요청을 거치는데 CORS 는 웹·앱 출처만 허용하므로, 다른 사이트가 붙여 보낼 수 없습니다.
 * 앱 화면 출처도 허용합니다(로그인 전 요청 등). 그 출처에서 온 요청은 세션 쿠키를 보지 않습니다(authenticate).
 */
export function csrfGuard(deps: Deps): MiddlewareHandler<AppEnv> {
  const allowed = new Set([...deps.config.allowedOrigins, ...deps.config.appOrigins]);
  return async (c, next) => {
    if (SAFE_METHODS.has(c.req.method)) return next();
    if (readBearer(c.req.header("authorization"))) return next();
    if (c.req.header(PARTICIPANT_HEADER)) return next();
    const origin = c.req.header("origin");
    if (!origin || !allowed.has(origin)) {
      throw new HttpError(403, "invalid_origin", "허용되지 않은 출처의 요청입니다.");
    }
    await next();
  };
}
