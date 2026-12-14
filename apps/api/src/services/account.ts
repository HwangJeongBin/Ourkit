import { DELETED_USER_NAME } from "@ourkit/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  events,
  appKv,
  authIdentities,
  errorReports,
  feedback,
  pushDevices,
  pushMutes,
  pushSent,
  sessions,
  spaceMembers,
  tickets,
  users,
} from "../db/schema";
import { leaveSpace } from "./spaces";
import { takeDownAllOf } from "./store";

/**
 * 회원 탈퇴(결정 2026-12-07: 기록은 남기고 이름만 지움).
 * 1. 들어가 있는 공간을 모두 나갑니다(공간 나가기와 같은 규칙: 소유권·만든 앱 넘김, 마지막 한 명이면 공간 삭제).
 * 2. 나만 보는 저장 값(owner_kind=user)을 지우고, 이름·사진·생년월일을 지워 '탈퇴한 사용자'로 바꿉니다.
 * 3. 스토어에 올린 앱을 내립니다(별명도 지움). 돌려주는 thumbKeys 는 부른 쪽이 저장소에서 지웁니다.
 * 4. 로그인 수단과 세션을 지웁니다. 같은 카카오 계정으로 다시 로그인하면 새 계정이 됩니다.
 * 1이 중간에 실패해도 아직 로그인 상태라 다시 시도하면 남은 공간부터 이어서 나갑니다.
 */
export async function deleteAccount(db: Db, userId: string, now: Date) {
  const memberships = await db
    .select({ spaceId: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, userId), isNull(spaceMembers.leftAt)));

  const left: { spaceId: string; spaceDeleted: boolean }[] = [];
  for (const { spaceId } of memberships) {
    const out = await leaveSpace(db, spaceId, userId, now);
    left.push({ spaceId, spaceDeleted: out.spaceDeleted });
  }

  let thumbKeys: string[] = [];
  await db.transaction(async (tx) => {
    await tx.delete(appKv).where(and(eq(appKv.ownerKind, "user"), eq(appKv.ownerId, userId)));
    await tx
      .update(users)
      .set({ displayName: DELETED_USER_NAME, avatarUrl: null, birthDate: null, updatedAt: now })
      .where(eq(users.id, userId));
    await tx.delete(authIdentities).where(eq(authIdentities.userId, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    // 알림 기기(세션과 함께 지워지지만 분명히)·끄기 설정·보낸 기록
    await tx.delete(pushDevices).where(eq(pushDevices.userId, userId));
    await tx.delete(pushMutes).where(eq(pushMutes.userId, userId));
    await tx.delete(pushSent).where(eq(pushSent.userId, userId));
    // 아직 안 쓴 로그인·실시간 표도 버립니다(탈퇴 직전에 받은 표로 다시 들어오지 못하게).
    await tx.delete(tickets).where(sql`${tickets.payload}->>'userId' = ${userId}`);
    // 사용 기록(설계 usage-logging 3장: 탈퇴하면 바로 지움)
    await tx.delete(events).where(eq(events.userId, userId));
    // 보내 준 오류 알림(코드 포함)도 지움
    await tx.delete(errorReports).where(eq(errorReports.userId, userId));
    // 보낸 의견·템플릿 요청도 지움
    await tx.delete(feedback).where(eq(feedback.userId, userId));
    // 스토어에 올린 앱은 내리고 별명을 지움(이미 가져간 앱은 가져간 사람 공간에 그대로)
    thumbKeys = await takeDownAllOf(tx, userId, now);
  });
  return { left, thumbKeys };
}
