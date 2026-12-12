import { DELETED_RETENTION_DAYS } from "@ourkit/schema";
import { type Column, and, isNotNull, lt, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { appRecords, apps, sessions, spaces } from "../db/schema";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 한 번에 지우는 행 수. 하루 한 번 돌아서, 밀려도 다음 날 이어서 지웁니다. */
export const PURGE_BATCH = 500;

/**
 * 지움 표시가 붙고 DELETED_RETENTION_DAYS 가 지난 공간·앱·기록을 DB 에서 완전히 지웁니다(4-6).
 * 공간을 지우면 FK(cascade)로 그 안의 앱·기록·kv·링크·참여자·HTML 버전이 함께 지워지고, 앱도 마찬가지입니다.
 * 사진(KV)은 공간·앱을 지울 때 이미 바로 지웁니다. 만료된 로그인 세션도 함께 지웁니다(그 기기의 알림 등록은 FK 로 같이).
 * Workers 예약 작업(하루 한 번)에서 부릅니다.
 */
export async function purgeDeleted(db: DbOrTx, now: Date) {
  const cutoff = new Date(now.getTime() - DELETED_RETENTION_DAYS * DAY_MS);
  const gone = (deletedAt: Column) => and(isNotNull(deletedAt), lt(deletedAt, cutoff));

  const s = await db
    .delete(spaces)
    .where(
      sql`${spaces.id} in (${db.select({ id: spaces.id }).from(spaces).where(gone(spaces.deletedAt)).limit(PURGE_BATCH)})`,
    )
    .returning({ id: spaces.id });
  const a = await db
    .delete(apps)
    .where(
      sql`${apps.id} in (${db.select({ id: apps.id }).from(apps).where(gone(apps.deletedAt)).limit(PURGE_BATCH)})`,
    )
    .returning({ id: apps.id });
  const r = await db
    .delete(appRecords)
    .where(
      sql`${appRecords.id} in (${db
        .select({ id: appRecords.id })
        .from(appRecords)
        .where(gone(appRecords.deletedAt))
        .limit(PURGE_BATCH)})`,
    )
    .returning({ id: appRecords.id });
  const se = await db
    .delete(sessions)
    .where(
      sql`${sessions.id} in (${db.select({ id: sessions.id }).from(sessions).where(lt(sessions.expiresAt, now)).limit(PURGE_BATCH)})`,
    )
    .returning({ id: sessions.id });
  return { spaces: s.length, apps: a.length, records: r.length, sessions: se.length };
}
