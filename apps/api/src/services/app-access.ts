import { type EngineId, type LinkLevel, TOKEN_PATTERN } from "@ourkit/schema";
import { and, eq, isNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { appEditors, appLinks, apps, linkParticipants, spaceMembers, spaces } from "../db/schema";
import { errors } from "../lib/http";
import { hashToken, isUuid } from "../lib/tokens";

/**
 * 앱과 앱 데이터에 대한 모든 접근은 이 파일의 두 관문 중 하나를 지납니다.
 * - resolveMemberAccess: 로그인한 공간 멤버 (/v1/apps/:appId/...)
 * - resolveLinkAccess: 공유 링크로 들어온 비회원 (/v1/l/:token/...)
 * 돌려주는 appId·spaceId 는 DB 에서 읽은 값이며, 데이터 쿼리는 반드시 이 두 값을 함께 조건으로 겁니다.
 * 조건에 맞지 않으면 존재를 숨기려고 항상 404 입니다.
 */

export type AppRow = typeof apps.$inferSelect;
export type LinkRow = typeof appLinks.$inferSelect;

export type MemberPrincipal = {
  kind: "member";
  userId: string;
  /** 앱 안에서의 역할 */
  appRole: "creator" | "editor" | "member";
};
export type ParticipantPrincipal = {
  kind: "participant";
  participantId: string;
  nickname: string | null;
  seq: number;
};
export type Principal = MemberPrincipal | ParticipantPrincipal;

export interface AppAccess<P extends Principal = Principal> {
  appId: string;
  spaceId: string;
  engine: EngineId;
  app: AppRow;
  principal: P;
  /** 링크로 들어왔을 때의 링크 설정 */
  link: LinkRow | null;
}

/** 만든 사람이나 편집자인지 (모든 기록 삭제, 설정 수정 가능) */
export const isManager = (p: Principal) =>
  p.kind === "member" && (p.appRole === "creator" || p.appRole === "editor");

export async function resolveMemberAccess(
  db: DbOrTx,
  appId: string,
  userId: string,
): Promise<AppAccess<MemberPrincipal>> {
  if (!isUuid(appId)) throw errors.notFound();
  const [row] = await db
    .select({ app: apps, editor: appEditors.userId })
    .from(apps)
    .innerJoin(spaces, and(eq(spaces.id, apps.spaceId), isNull(spaces.deletedAt)))
    .innerJoin(
      spaceMembers,
      and(
        eq(spaceMembers.spaceId, apps.spaceId),
        eq(spaceMembers.userId, userId),
        isNull(spaceMembers.leftAt),
      ),
    )
    .leftJoin(appEditors, and(eq(appEditors.appId, apps.id), eq(appEditors.userId, userId)))
    .where(and(eq(apps.id, appId), isNull(apps.deletedAt)))
    .limit(1);
  if (!row) throw errors.notFound();
  const appRole =
    row.app.creatorId === userId ? "creator" : row.editor ? "editor" : ("member" as const);
  return {
    appId: row.app.id,
    spaceId: row.app.spaceId,
    engine: row.app.engine,
    app: row.app,
    principal: { kind: "member", userId, appRole },
    link: null,
  };
}

/** 켜져 있는 링크와 그 앱. 링크가 꺼졌거나, 재발급 전 토큰이거나, 앱·공간이 지워졌으면 404. */
export async function findOpenLink(db: DbOrTx, token: string) {
  if (!TOKEN_PATTERN.test(token)) throw errors.notFound();
  const [row] = await db
    .select({ link: appLinks, app: apps })
    .from(appLinks)
    .innerJoin(apps, and(eq(apps.id, appLinks.appId), isNull(apps.deletedAt)))
    .innerJoin(spaces, and(eq(spaces.id, apps.spaceId), isNull(spaces.deletedAt)))
    .where(and(eq(appLinks.token, token), eq(appLinks.enabled, true)))
    .limit(1);
  if (!row) throw errors.notFound();
  return row;
}

/** 참여자 토큰으로 참여자를 찾습니다. 다른 앱이나 재발급 전 링크의 참여자면 null. */
export async function findParticipant(db: DbOrTx, link: LinkRow, secret: string | null) {
  if (!secret || !TOKEN_PATTERN.test(secret)) return null;
  const [p] = await db
    .select()
    .from(linkParticipants)
    .where(
      and(
        eq(linkParticipants.secretHash, hashToken(secret)),
        eq(linkParticipants.appId, link.appId),
        eq(linkParticipants.generation, link.generation),
      ),
    )
    .limit(1);
  return p ?? null;
}

export async function resolveLinkAccess(
  db: DbOrTx,
  token: string,
  secret: string | null,
): Promise<AppAccess<ParticipantPrincipal>> {
  const { link, app } = await findOpenLink(db, token);
  const p = await findParticipant(db, link, secret);
  if (!p) throw errors.participantRequired();
  return {
    appId: app.id,
    spaceId: app.spaceId,
    engine: app.engine,
    app,
    principal: { kind: "participant", participantId: p.id, nickname: p.nickname, seq: p.seq },
    link,
  };
}

/** 링크 참여자에게 적용할 권한 단계. 단계를 고를 수 없는 엔진은 의미 없음. */
export const linkLevelOf = (link: LinkRow | null): LinkLevel => link?.level ?? "view";

export const participantName = (p: { nickname: string | null; seq: number }) =>
  p.nickname ?? `익명 ${p.seq}`;
