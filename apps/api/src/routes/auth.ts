import { DevLoginInput, UpdateMeInput } from "@ourkit/schema";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { requireUser } from "../auth/middleware";
import {
  clearSessionCookie,
  createSession,
  revokeSessionById,
  setSessionCookie,
} from "../auth/session";
import { users } from "../db/schema";
import { HttpError, errors, parseJson } from "../lib/http";
import { randomToken } from "../lib/tokens";
import { findOrCreateUser, getUser, normalizeDisplayName, toMe } from "../services/users";
import type { AppEnv, Deps } from "../types";

const OAUTH_COOKIE = "ok_oauth_state";
const OAUTH_COOKIE_PATH = "/v1/auth/kakao";

/** 오픈 리다이렉트 방지: '/' 로 시작하는 같은 사이트 경로만 허용. */
export function safeNext(next: string | undefined | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  // 제어 문자(개행 등)가 있으면 거부
  for (let i = 0; i < next.length; i++) if (next.charCodeAt(i) < 0x20) return "/";
  return next;
}

export function authRoutes(deps: Deps) {
  const { config } = deps;
  const r = new Hono<AppEnv>();

  // ── 카카오 로그인 (웹) ──────────────────────────────────
  r.get("/auth/kakao/start", (c) => {
    if (!deps.kakao) {
      throw new HttpError(503, "unavailable", "카카오 로그인이 설정되지 않았습니다.");
    }
    const next = safeNext(c.req.query("next"));
    // 웹이 카카오톡 인앱 브라우저를 감지하면 auto=1 로 호출합니다 → prompt=none 자동 로그인.
    const auto = c.req.query("auto") === "1";
    const state = randomToken();
    setCookie(c, OAUTH_COOKIE, JSON.stringify({ state, next }), {
      path: OAUTH_COOKIE_PATH,
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "Lax",
      maxAge: 10 * 60,
    });
    return c.redirect(deps.kakao.authorizeUrl({ state, promptNone: auto }), 302);
  });

  r.get("/auth/kakao/callback", async (c) => {
    if (!deps.kakao) {
      throw new HttpError(503, "unavailable", "카카오 로그인이 설정되지 않았습니다.");
    }
    const raw = getCookie(c, OAUTH_COOKIE);
    deleteCookie(c, OAUTH_COOKIE, { path: OAUTH_COOKIE_PATH });
    let saved: { state?: unknown; next?: unknown } = {};
    try {
      saved = raw ? JSON.parse(raw) : {};
    } catch {
      saved = {};
    }
    const state = c.req.query("state");
    if (typeof saved.state !== "string" || !state || saved.state !== state) {
      throw errors.badRequest("로그인 요청이 만료되었거나 올바르지 않습니다. 다시 시도해 주세요.");
    }
    const next = safeNext(typeof saved.next === "string" ? saved.next : "/");
    const toLogin = (error: string) =>
      c.redirect(
        `${config.webOrigin}/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent(error)}`,
        302,
      );

    const kakaoError = c.req.query("error");
    if (kakaoError) {
      // prompt=none 인데 동의가 필요하거나 로그인 상태가 아니면 → 일반 로그인 버튼을 보여 주도록 돌려보냄
      if (kakaoError === "consent_required" || kakaoError === "login_required") {
        return toLogin("auto_login_failed");
      }
      return toLogin("kakao_denied");
    }
    const code = c.req.query("code");
    if (!code) throw errors.badRequest("인가 코드가 없습니다.");

    let profile: Awaited<ReturnType<NonNullable<Deps["kakao"]>["getProfile"]>>;
    try {
      const { accessToken } = await deps.kakao.exchangeCode(code);
      profile = await deps.kakao.getProfile(accessToken);
    } catch (e) {
      console.error("[kakao] 로그인 실패", e);
      return toLogin("kakao_failed");
    }

    const now = deps.now();
    const { user } = await findOrCreateUser(
      c.var.db,
      {
        provider: "kakao",
        providerUserId: profile.id,
        displayName: normalizeDisplayName(profile.nickname, "카카오 사용자"),
        avatarUrl: profile.profileImageUrl,
      },
      now,
    );
    const token = await createSession(c.var.db, user.id, "web", now);
    setSessionCookie(c, config, token);
    return c.redirect(`${config.webOrigin}${next}`, 302);
  });

  // ── 로그아웃 ────────────────────────────────────────────
  r.post("/auth/logout", async (c) => {
    const auth = c.var.auth;
    if (auth) await revokeSessionById(c.var.db, auth.sessionId, deps.now());
    clearSessionCookie(c, config);
    return c.json({ ok: true as const });
  });

  // ── 개발용 로그인 (DEV_LOGIN=1, 운영 불가) ───────────────
  if (config.devLogin) {
    r.post("/auth/dev-login", async (c) => {
      const input = await parseJson(c, DevLoginInput);
      const now = deps.now();
      const { user } = await findOrCreateUser(
        c.var.db,
        { provider: "dev", providerUserId: input.name, displayName: input.name, avatarUrl: null },
        now,
      );
      if (input.mode === "token") {
        const token = await createSession(c.var.db, user.id, "app", now);
        return c.json({ user: toMe(user), sessionToken: token });
      }
      const token = await createSession(c.var.db, user.id, "web", now);
      setSessionCookie(c, config, token);
      return c.json({ user: toMe(user) });
    });
  }

  // ── 내 정보 ─────────────────────────────────────────────
  r.get("/me", async (c) => {
    const auth = requireUser(c);
    const user = await getUser(c.var.db, auth.userId);
    if (!user) throw errors.unauthorized();
    return c.json(toMe(user));
  });

  r.patch("/me", async (c) => {
    const auth = requireUser(c);
    const input = await parseJson(c, UpdateMeInput);
    const [user] = await c.var.db
      .update(users)
      .set({ displayName: input.displayName, updatedAt: deps.now() })
      .where(eq(users.id, auth.userId))
      .returning();
    if (!user) throw errors.unauthorized();
    return c.json(toMe(user));
  });

  return r;
}
