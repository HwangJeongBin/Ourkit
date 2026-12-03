import { SESSION_COOKIE, SESSION_TTL_DAYS } from "@ourkit/schema";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import type { Config } from "../config";
import type { DbOrTx } from "../db/client";
import { sessions } from "../db/schema";
import { hashToken, randomToken } from "../lib/tokens";

const DAY_MS = 24 * 60 * 60 * 1000;
/** last_used_at 은 이 간격보다 오래됐을 때만 갱신해 쓰기 부하를 줄입니다. */
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export async function createSession(
  db: DbOrTx,
  userId: string,
  client: "web" | "app",
  now: Date,
): Promise<string> {
  const token = randomToken();
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    client,
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + SESSION_TTL_DAYS * DAY_MS),
  });
  return token;
}

export async function findActiveSession(db: DbOrTx, token: string, now: Date) {
  const id = hashToken(token);
  const [row] = await db
    .select({ id: sessions.id, userId: sessions.userId, lastUsedAt: sessions.lastUsedAt })
    .from(sessions)
    .where(and(eq(sessions.id, id), isNull(sessions.revokedAt), gt(sessions.expiresAt, now)))
    .limit(1);
  if (!row) return null;
  if (now.getTime() - row.lastUsedAt.getTime() > TOUCH_INTERVAL_MS) {
    await db.update(sessions).set({ lastUsedAt: now }).where(eq(sessions.id, id));
  }
  return { sessionId: row.id, userId: row.userId };
}

export async function revokeSessionById(db: DbOrTx, sessionId: string, now: Date) {
  await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

function cookieBase(config: Config) {
  return {
    path: "/",
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: "Lax" as const,
    domain: config.cookieDomain,
  };
}

export function setSessionCookie(c: Context, config: Config, token: string) {
  setCookie(c, SESSION_COOKIE, token, {
    ...cookieBase(config),
    maxAge: SESSION_TTL_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(c: Context, config: Config) {
  deleteCookie(c, SESSION_COOKIE, cookieBase(config));
}
