import { createHash, timingSafeEqual } from "node:crypto";
import {
  APP_AUTH_URL,
  AppLoginInput,
  DeleteMeInput,
  DevLoginInput,
  LOGIN_TICKET_TTL_MS,
  MAX_AGE,
  MIN_SIGNUP_AGE,
  PKCE_CHALLENGE_PATTERN,
  REVIEW_DISPLAY_NAME,
  ReviewLoginInput,
  SetBirthDateInput,
  UpdateMeInput,
  ageOn,
} from "@ourkit/schema";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { requireUser } from "../auth/middleware";
import {
  clearSessionCookie,
  createSession,
  revokeSessionById,
  setSessionCookie,
} from "../auth/session";
import { apps, users } from "../db/schema";
import { HttpError, errors, parseJson } from "../lib/http";
import { inBackground } from "../lib/live";
import { randomToken } from "../lib/tokens";
import { deleteAccount } from "../services/account";
import { removeSpacePhotos } from "../services/photos";
import { removeSessionDevices } from "../services/push";
import { consumeTicket, issueTicket } from "../services/tickets";
import {
  fillBirthDate,
  findOrCreateUser,
  getUser,
  normalizeDisplayName,
  toMe,
} from "../services/users";
import type { AppEnv, Deps } from "../types";

const OAUTH_COOKIE = "ok_oauth_state";
/** 개발용 로그인으로 처음 만든 사용자의 생년월일(성인) */
const DEV_BIRTH_DATE = "2000-01-01";
/** 스토어 심사 계정의 생년월일(성인) */
const REVIEW_BIRTH_DATE = "1990-01-01";
const OAUTH_COOKIE_PATH = "/v1/auth/kakao";

/** 오픈 리다이렉트 방지: '/' 로 시작하는 같은 사이트 경로만 허용. */
export function safeNext(next: string | undefined | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/";
  // 제어 문자(개행 등)가 있으면 거부
  for (let i = 0; i < next.length; i++) if (next.charCodeAt(i) < 0x20) return "/";
  return next;
}

/** 앱으로 돌아가는 주소(ourkit://auth?…) */
function appAuthUrl(params: Record<string, string>) {
  return `${APP_AUTH_URL}?${new URLSearchParams(params).toString()}`;
}

/** 두 문자열이 같은지 시간 차 없이 비교(해시해서 길이를 맞춤) */
function sameSecret(a: string, b: string) {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** PKCE S256: base64url(SHA-256(verifier)) 이 start 때 받은 challenge 와 같은지 */
function verifierMatches(verifier: string, challenge: unknown) {
  if (typeof challenge !== "string") return false;
  const a = Buffer.from(createHash("sha256").update(verifier).digest("base64url"));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

const loginTicketInvalid = () =>
  new HttpError(401, "ticket_invalid", "로그인 표가 없거나 이미 썼어요. 다시 로그인해 주세요.");

export function authRoutes(deps: Deps) {
  const { config } = deps;
  const r = new Hono<AppEnv>();

  // ── 카카오 로그인 (웹, 앱) ──────────────────────────────
  // 앱(4-2)은 시스템 브라우저로 start?client=app&challenge=… 를 엽니다. 콜백은 세션 쿠키 대신
  // 60초 1회용 로그인 표를 ourkit://auth?ticket=… 로 넘기고, 앱이 verifier 와 함께 토큰으로 바꿉니다.
  r.get("/auth/kakao/start", (c) => {
    if (!deps.kakao) {
      throw new HttpError(503, "unavailable", "카카오 로그인이 설정되지 않았습니다.");
    }
    const next = safeNext(c.req.query("next"));
    // 웹이 카카오톡 인앱 브라우저를 감지하면 auto=1 로 호출합니다 → prompt=none 자동 로그인.
    const auto = c.req.query("auto") === "1";
    const forApp = c.req.query("client") === "app";
    const challenge = c.req.query("challenge") ?? "";
    if (forApp && !PKCE_CHALLENGE_PATTERN.test(challenge)) {
      throw errors.badRequest("앱 로그인에는 challenge 가 필요합니다.");
    }
    const state = randomToken();
    const saved = forApp ? { state, next, client: "app", challenge } : { state, next };
    setCookie(c, OAUTH_COOKIE, JSON.stringify(saved), {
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
    let saved: { state?: unknown; next?: unknown; client?: unknown; challenge?: unknown } = {};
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
    const forApp = saved.client === "app";
    const toLogin = (error: string) =>
      c.redirect(
        forApp
          ? appAuthUrl({ error, next })
          : `${config.webOrigin}/login?next=${encodeURIComponent(next)}&error=${encodeURIComponent(error)}`,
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
    if (forApp) {
      const { ticket } = await issueTicket(c.var.db, {
        purpose: "login",
        appId: null,
        payload: { userId: user.id, challenge: saved.challenge },
        now,
        ttlMs: LOGIN_TICKET_TTL_MS,
      });
      return c.redirect(appAuthUrl({ ticket, next }), 302);
    }
    const token = await createSession(c.var.db, user.id, "web", now);
    setSessionCookie(c, config, token);
    return c.redirect(`${config.webOrigin}${next}`, 302);
  });

  /** 앱: 로그인 표 + verifier → Bearer 토큰(본문으로만, 쿠키 없음). 표는 한 번 쓰면 끝. */
  r.post("/auth/app-login", async (c) => {
    const input = await parseJson(c, AppLoginInput);
    const now = deps.now();
    const got = await consumeTicket(c.var.db, "login", input.ticket, now);
    if (!got || !verifierMatches(input.verifier, got.payload.challenge)) throw loginTicketInvalid();
    const userId = got.payload.userId;
    const user = typeof userId === "string" ? await getUser(c.var.db, userId) : null;
    if (!user) throw loginTicketInvalid();
    const sessionToken = await createSession(c.var.db, user.id, "app", now);
    return c.json({ user: toMe(user, now), sessionToken });
  });

  // ── 로그아웃 ────────────────────────────────────────────
  r.post("/auth/logout", async (c) => {
    const auth = c.var.auth;
    if (auth) {
      await revokeSessionById(c.var.db, auth.sessionId, deps.now());
      // 이 로그인으로 등록한 기기에는 더 알림을 보내지 않습니다.
      await removeSessionDevices(c.var.db, auth.sessionId);
    }
    clearSessionCookie(c, config);
    return c.json({ ok: true as const });
  });

  // ── 개발용 로그인 (DEV_LOGIN=1, 운영 불가) ───────────────
  if (config.devLogin) {
    r.post("/auth/dev-login", async (c) => {
      const input = await parseJson(c, DevLoginInput);
      const now = deps.now();
      const found = await findOrCreateUser(
        c.var.db,
        { provider: "dev", providerUserId: input.name, displayName: input.name, avatarUrl: null },
        now,
      );
      // 처음 만들 때만 생년월일을 채웁니다(null 이면 비워 둬서 생년월일 화면을 시험).
      const birthDate = input.birthDate === undefined ? DEV_BIRTH_DATE : input.birthDate;
      const user =
        found.created && birthDate
          ? await fillBirthDate(c.var.db, found.user, birthDate, now)
          : found.user;
      if (input.mode === "token") {
        const token = await createSession(c.var.db, user.id, "app", now);
        return c.json({ user: toMe(user, now), sessionToken: token });
      }
      const token = await createSession(c.var.db, user.id, "web", now);
      setSessionCookie(c, config, token);
      return c.json({ user: toMe(user, now) });
    });
  }

  // ── 스토어 심사용 로그인 (REVIEW_LOGIN_CODE 가 있을 때만) ──
  // 카카오 계정이 없는 심사자를 위한 것. 코드가 맞으면 정해 둔 심사 계정 하나로 들어갑니다.
  r.post("/auth/review-login", async (c) => {
    const code = config.reviewLoginCode;
    if (!code) throw errors.notFound();
    if (!(await deps.rateLimiter.take(`review-login:${deps.clientIp(c)}`, "secretTry"))) {
      throw errors.rateLimited();
    }
    const input = await parseJson(c, ReviewLoginInput);
    if (!sameSecret(input.code, code)) {
      throw new HttpError(401, "review_code_invalid", "코드가 맞지 않아요.");
    }
    const now = deps.now();
    const found = await findOrCreateUser(
      c.var.db,
      {
        provider: "review",
        providerUserId: "store-review",
        displayName: REVIEW_DISPLAY_NAME,
        avatarUrl: null,
      },
      now,
    );
    // 심사 계정은 성인으로 둡니다(심사자가 모든 기능을 볼 수 있게).
    const user = await fillBirthDate(c.var.db, found.user, REVIEW_BIRTH_DATE, now);
    if (input.mode === "token") {
      const token = await createSession(c.var.db, user.id, "app", now);
      return c.json({ user: toMe(user, now), sessionToken: token });
    }
    const token = await createSession(c.var.db, user.id, "web", now);
    setSessionCookie(c, config, token);
    return c.json({ user: toMe(user, now) });
  });

  /** 회원 탈퇴 처리(내 정보 > 회원 탈퇴, 만 14세 미만 생년월일). 쿠키도 지웁니다. */
  async function removeAccount(c: Context<AppEnv>, userId: string, now: Date) {
    const { left, thumbKeys } = await deleteAccount(c.var.db, userId, now);
    // 내린 스토어 앱의 썸네일
    for (const key of thumbKeys) await deps.photos?.delete(key);
    // 아무도 남지 않아 지워진 공간(내 공간 등)의 사진은 저장소에서도 지웁니다.
    for (const s of left) {
      if (s.spaceDeleted) await removeSpacePhotos(c.var.db, deps.photos, s.spaceId, now);
    }
    // 이 사람이 붙어 있던 실시간 연결을 끊습니다(지워진 공간은 모두).
    const ids = left.length
      ? await c.var.db
          .select({ id: apps.id, spaceId: apps.spaceId })
          .from(apps)
          .where(
            inArray(
              apps.spaceId,
              left.map((s) => s.spaceId),
            ),
          )
      : [];
    const gone = new Set(left.filter((s) => s.spaceDeleted).map((s) => s.spaceId));
    inBackground(
      c,
      Promise.all(
        ids.map(({ id, spaceId }) =>
          deps.live.disconnect(id, gone.has(spaceId) ? undefined : { kind: "member", who: userId }),
        ),
      ).then(() => {}),
    );
    clearSessionCookie(c, config);
  }

  // ── 내 정보 ─────────────────────────────────────────────
  r.get("/me", async (c) => {
    const auth = requireUser(c);
    const user = await getUser(c.var.db, auth.userId);
    if (!user) throw errors.unauthorized();
    return c.json(toMe(user, deps.now()));
  });

  // ── 생년월일 (결정 2026-12-14) ───────────────────────────
  // 한 번만 받습니다. 만 14세 미만이면 저장하지 않고 바로 탈퇴 처리합니다(14세 미만 정보를 남기지 않음).
  r.post("/me/birth-date", async (c) => {
    const auth = requireUser(c);
    const input = await parseJson(c, SetBirthDateInput);
    const now = deps.now();
    const age = ageOn(input.birthDate, now);
    if (age === null || age < 0 || age > MAX_AGE)
      throw errors.badRequest("생년월일을 확인해 주세요.");
    const user = await getUser(c.var.db, auth.userId);
    if (!user) throw errors.unauthorized();
    if (user.birthDate) throw errors.conflict("생년월일은 이미 넣었어요.");
    if (age < MIN_SIGNUP_AGE) {
      await removeAccount(c, auth.userId, now);
      throw new HttpError(403, "under_14", "만 14세 미만은 가입할 수 없어요.");
    }
    const [saved] = await c.var.db
      .update(users)
      .set({ birthDate: input.birthDate, updatedAt: now })
      .where(and(eq(users.id, auth.userId), isNull(users.birthDate)))
      .returning();
    if (!saved) throw errors.conflict("생년월일은 이미 넣었어요.");
    return c.json(toMe(saved, now));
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
    return c.json(toMe(user, deps.now()));
  });

  // ── 회원 탈퇴 (결정 2026-12-07: 기록은 남기고 이름만 지움) ──
  r.delete("/me", async (c) => {
    const auth = requireUser(c);
    await parseJson(c, DeleteMeInput);
    await removeAccount(c, auth.userId, deps.now());
    return c.json({ ok: true as const });
  });

  return r;
}
