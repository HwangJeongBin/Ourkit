import {
  PUSH_DEVICES_PER_USER,
  PUSH_RECORD_INTERVAL_MS,
  type PushPlatform,
  type RegisterPushDeviceInput,
} from "@ourkit/schema";
import { and, eq, gt, inArray, isNull, lte, ne, notExists, or, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import {
  pushDevices,
  pushMutes,
  pushSent,
  sessions,
  spaceMembers,
  spaces,
  users,
} from "../db/schema";
import type { PushMessage, PushSender, pushTokenCrypto } from "../lib/push";
import { hashToken } from "../lib/tokens";
import { type AppAccess, activeSurprise, participantName } from "./app-access";

/**
 * 알림(4-3, 설계 stage4 3장).
 * - 받는 사람: 그 공간의 지금 멤버 중 알림을 켠 사람(공간·앱 끄기), 쓴 사람 본인과 깜짝 숨김 주인공은 뺌
 * - 기기: 등록한 로그인 세션이 살아 있을 때만(로그아웃·만료면 보내지 않음)
 * - 문구: 누가 어느 앱에 썼는지만, 기록 내용은 넣지 않음(알림은 Google·Apple 서버를 거침)
 */
export type PushCrypto = ReturnType<typeof pushTokenCrypto>;

export async function registerDevice(
  db: DbOrTx,
  who: { userId: string; sessionId: string },
  input: RegisterPushDeviceInput,
  crypt: PushCrypto,
  now: Date,
) {
  const id = hashToken(input.token);
  const tokenEnc = await crypt.encrypt(input.token);
  // 같은 기기(토큰)를 다른 계정으로 다시 등록하면 새 계정 것으로 옮김
  await db
    .insert(pushDevices)
    .values({ id, ...who, platform: input.platform, tokenEnc, createdAt: now, lastUsedAt: now })
    .onConflictDoUpdate({
      target: pushDevices.id,
      set: { ...who, platform: input.platform, tokenEnc, lastUsedAt: now },
    });
  // 한 사람의 기기는 최근 PUSH_DEVICES_PER_USER 개까지만
  await db.execute(sql`
    DELETE FROM ${pushDevices} WHERE ${pushDevices.userId} = ${who.userId} AND ${pushDevices.id} NOT IN (
      SELECT ${pushDevices.id} FROM ${pushDevices} WHERE ${pushDevices.userId} = ${who.userId}
      ORDER BY ${pushDevices.lastUsedAt} DESC LIMIT ${PUSH_DEVICES_PER_USER})`);
}

export async function unregisterDevice(db: DbOrTx, userId: string, token: string) {
  await db
    .delete(pushDevices)
    .where(and(eq(pushDevices.id, hashToken(token)), eq(pushDevices.userId, userId)));
}

export async function removeSessionDevices(db: DbOrTx, sessionId: string) {
  await db.delete(pushDevices).where(eq(pushDevices.sessionId, sessionId));
}

// ── 끄기 설정 ──
export async function getMuted(
  db: DbOrTx,
  userId: string,
  kind: "space" | "app",
  targetId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ u: pushMutes.userId })
    .from(pushMutes)
    .where(
      and(eq(pushMutes.userId, userId), eq(pushMutes.kind, kind), eq(pushMutes.targetId, targetId)),
    )
    .limit(1);
  return !!row;
}

/** 접근 확인(공간 멤버·앱 접근)은 부르는 쪽에서 먼저 합니다. */
export async function setMuted(
  db: DbOrTx,
  userId: string,
  kind: "space" | "app",
  targetId: string,
  muted: boolean,
  now: Date,
) {
  if (muted) {
    await db
      .insert(pushMutes)
      .values({ userId, kind, targetId, createdAt: now })
      .onConflictDoNothing();
  } else {
    await db
      .delete(pushMutes)
      .where(
        and(
          eq(pushMutes.userId, userId),
          eq(pushMutes.kind, kind),
          eq(pushMutes.targetId, targetId),
        ),
      );
  }
}

// ── 보내기 ──
interface Target {
  id: string;
  userId: string;
  tokenEnc: string;
  platform: PushPlatform;
}

/** 공간의 지금 멤버 중 알림 받을 기기. exclude 는 뺄 사용자, appId 가 있으면 앱 끄기도 봄 */
async function targets(
  db: DbOrTx,
  spaceId: string,
  exclude: (string | null | undefined)[],
  appId: string | null,
  now: Date,
): Promise<Target[]> {
  const skip = exclude.filter((x): x is string => !!x);
  const muted = db
    .select({ u: pushMutes.userId })
    .from(pushMutes)
    .where(
      and(
        eq(pushMutes.userId, spaceMembers.userId),
        or(
          and(eq(pushMutes.kind, "space"), eq(pushMutes.targetId, spaceId)),
          appId ? and(eq(pushMutes.kind, "app"), eq(pushMutes.targetId, appId)) : sql`false`,
        ),
      ),
    );
  return db
    .select({
      id: pushDevices.id,
      userId: pushDevices.userId,
      tokenEnc: pushDevices.tokenEnc,
      platform: pushDevices.platform,
    })
    .from(spaceMembers)
    .innerJoin(spaces, and(eq(spaces.id, spaceMembers.spaceId), isNull(spaces.deletedAt)))
    .innerJoin(pushDevices, eq(pushDevices.userId, spaceMembers.userId))
    .innerJoin(
      sessions,
      and(
        eq(sessions.id, pushDevices.sessionId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .where(
      and(
        eq(spaceMembers.spaceId, spaceId),
        isNull(spaceMembers.leftAt),
        ...skip.map((u) => ne(spaceMembers.userId, u)),
        notExists(muted),
      ),
    );
}

async function deliver(
  db: DbOrTx,
  sender: PushSender,
  crypt: PushCrypto,
  list: Target[],
  msg: PushMessage,
) {
  const gone: string[] = [];
  const results = await Promise.all(
    list.map(async (d) => {
      const token = await crypt.decrypt(d.tokenEnc);
      const r = token ? await sender.send(token, d.platform, msg) : "gone";
      if (r === "gone") gone.push(d.id);
      return r;
    }),
  );
  // 운영에서 알림이 안 올 때 원인을 보기 위한 개수만(토큰·사람 정보 없음)
  const count = (k: string) => results.filter((r) => r === k).length;
  console.log(`[push] 보냄 ok=${count("ok")} gone=${count("gone")} error=${count("error")}`);
  if (gone.length > 0) await db.delete(pushDevices).where(inArray(pushDevices.id, gone));
}

/** 앱에서 일어난 일: 새 기록(added)·기록 수정이나 공유 저장(updated). 삭제는 알리지 않음 */
export type AppActivity = "added" | "updated";

/** 받침이 있으면 '을', 없으면 '를'. 한글로 끝나지 않으면 '을(를)' */
export function objectParticle(word: string) {
  const code = word.trim().codePointAt(word.trim().length - 1) ?? 0;
  if (code < 0xac00 || code > 0xd7a3) return "을(를)";
  return (code - 0xac00) % 28 === 0 ? "를" : "을";
}

/** 내 공간 앱에서 다른 사람이 한 일. 같은 앱은 사람마다 10분에 한 번(추가·수정 합쳐서) */
export async function notifyAppActivity(
  db: DbOrTx,
  sender: PushSender,
  crypt: PushCrypto,
  a: AppAccess,
  kind: AppActivity,
  now: Date,
) {
  const author = a.principal.kind === "member" ? a.principal.userId : null;
  const list = await targets(
    db,
    a.spaceId,
    [author, activeSurprise(a.app, now)?.userId],
    a.appId,
    now,
  );
  console.log(`[push] 앱 알림(${kind}) 대상 기기 ${list.length}대`);
  if (list.length === 0) return;

  const userIds = [...new Set(list.map((d) => d.userId))];
  const cutoff = new Date(now.getTime() - PUSH_RECORD_INTERVAL_MS);
  const allowed = await db
    .insert(pushSent)
    .values(userIds.map((userId) => ({ userId, appId: a.appId, sentAt: now })))
    .onConflictDoUpdate({
      target: [pushSent.userId, pushSent.appId],
      set: { sentAt: now },
      setWhere: lte(pushSent.sentAt, cutoff),
    })
    .returning({ userId: pushSent.userId });
  const ok = new Set(allowed.map((r) => r.userId));
  const send = list.filter((d) => ok.has(d.userId));
  if (send.length === 0) {
    console.log("[push] 10분 안에 보낸 적 있어 건너뜀");
    return;
  }

  const [row] = await db
    .select({ space: spaces.name })
    .from(spaces)
    .where(eq(spaces.id, a.spaceId));
  let name: string;
  if (a.principal.kind === "participant") name = participantName(a.principal);
  else {
    const [u] = await db
      .select({ name: users.displayName })
      .from(users)
      .where(eq(users.id, a.principal.userId));
    name = u?.name ?? "누군가";
  }
  // 기록 내용은 넣지 않습니다(누가, 어느 앱에만).
  const title = a.app.title;
  await deliver(db, sender, crypt, send, {
    title: row?.space ?? "Ourkit",
    body:
      kind === "added"
        ? `${name}님이 '${title}'에 새 기록을 남겼어요`
        : `${name}님이 '${title}'${objectParticle(title)} 업데이트했어요`,
    path: `/a/${a.appId}`,
    kind,
  });
}

/** 공간에 새 멤버 */
export async function notifyNewMember(
  db: DbOrTx,
  sender: PushSender,
  crypt: PushCrypto,
  spaceId: string,
  newUserId: string,
  now: Date,
) {
  const list = await targets(db, spaceId, [newUserId], null, now);
  if (list.length === 0) return;
  const [row] = await db
    .select({ space: spaces.name, name: users.displayName })
    .from(spaces)
    .innerJoin(users, eq(users.id, newUserId))
    .where(eq(spaces.id, spaceId));
  if (!row) return;
  await deliver(db, sender, crypt, list, {
    title: row.space,
    body: `${row.name}님이 들어왔어요`,
    path: `/s/${spaceId}`,
    kind: "member",
  });
}
