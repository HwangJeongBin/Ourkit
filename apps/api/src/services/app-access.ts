import { type EngineId, type LinkLevel, TOKEN_PATTERN } from "@ourkit/schema";
import { and, eq, isNull, sql } from "drizzle-orm";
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

/**
 * 깜짝 숨김(설계 4장 ⑨)이 아직 걸려 있으면 주인공과 공개 시각. 지났거나 없으면 null.
 * 앱 설정(config.surprise)에 있고, 주인공은 공개 전까지 모든 경로에서 404 입니다.
 */
export function activeSurprise(app: AppRow, now: Date): { userId: string; revealAt: Date } | null {
  const s = (app.config as { surprise?: { userId?: unknown; revealAt?: unknown } }).surprise;
  if (!s || typeof s.userId !== "string" || typeof s.revealAt !== "string") return null;
  const at = new Date(s.revealAt);
  if (Number.isNaN(at.getTime()) || now.getTime() >= at.getTime()) return null;
  return { userId: s.userId, revealAt: at };
}

/** 로그인한 사람이 이 앱의 깜짝 숨김 주인공이면 404(링크로 들어와도). */
export function blockSurpriseHero(app: AppRow, userId: string | null | undefined, now: Date) {
  if (userId && activeSurprise(app, now)?.userId === userId) throw errors.notFound();
}

export async function resolveMemberAccess(
  db: DbOrTx,
  appId: string,
  userId: string,
  now: Date,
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
  blockSurpriseHero(row.app, userId, now);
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

export type ParticipantRow = typeof linkParticipants.$inferSelect;

/**
 * 켜져 있는 링크와 그 앱, 그리고 (토큰을 줬다면) 그 링크의 참여자를 쿼리 한 번으로 찾습니다.
 * 링크가 꺼졌거나, 재발급 전 토큰이거나, 앱·공간이 지워졌으면 404.
 * 참여자는 같은 앱·같은 세대(재발급 이후)일 때만 인정하고, 아니면 null 입니다.
 */
export async function findOpenLink(
  db: DbOrTx,
  token: string,
  secret: string | null = null,
): Promise<{ link: LinkRow; app: AppRow; participant: ParticipantRow | null }> {
  if (!TOKEN_PATTERN.test(token)) throw errors.notFound();
  const validSecret = secret && TOKEN_PATTERN.test(secret) ? secret : null;
  const base = db
    .select({ link: appLinks, app: apps, participant: linkParticipants })
    .from(appLinks)
    .innerJoin(apps, and(eq(apps.id, appLinks.appId), isNull(apps.deletedAt)))
    .innerJoin(spaces, and(eq(spaces.id, apps.spaceId), isNull(spaces.deletedAt)))
    .leftJoin(
      linkParticipants,
      validSecret
        ? and(
            eq(linkParticipants.secretHash, hashToken(validSecret)),
            eq(linkParticipants.appId, appLinks.appId),
            eq(linkParticipants.generation, appLinks.generation),
          )
        : sql`false`,
    )
    .where(and(eq(appLinks.token, token), eq(appLinks.enabled, true)))
    .limit(1);
  const [row] = await base;
  if (!row) throw errors.notFound();
  // 신고가 쌓여 닫힌 링크: 참여·보기·쓰기·실시간 모두 막습니다(공간 멤버는 그대로 씀).
  if (row.link.blockedAt) throw errors.linkBlocked();
  return row;
}

export async function resolveLinkAccess(
  db: DbOrTx,
  token: string,
  secret: string | null,
): Promise<AppAccess<ParticipantPrincipal>> {
  const { link, app, participant: p } = await findOpenLink(db, token, secret);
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

/**
 * 실행 표(run ticket) 안의 참여자 id 로 다시 확인합니다. 표에는 참여자 토큰이 없으므로
 * 링크가 지금도 켜져 있고, 그 참여자가 이 앱·같은 세대(재발급 이후)일 때만 인정합니다.
 */
export async function resolveParticipantById(
  db: DbOrTx,
  appId: string,
  participantId: string,
): Promise<AppAccess<ParticipantPrincipal>> {
  if (!isUuid(appId) || !isUuid(participantId)) throw errors.notFound();
  const [row] = await db
    .select({ link: appLinks, app: apps, participant: linkParticipants })
    .from(appLinks)
    .innerJoin(apps, and(eq(apps.id, appLinks.appId), isNull(apps.deletedAt)))
    .innerJoin(spaces, and(eq(spaces.id, apps.spaceId), isNull(spaces.deletedAt)))
    .innerJoin(
      linkParticipants,
      and(
        eq(linkParticipants.id, participantId),
        eq(linkParticipants.appId, appLinks.appId),
        eq(linkParticipants.generation, appLinks.generation),
      ),
    )
    .where(and(eq(appLinks.appId, appId), eq(appLinks.enabled, true)))
    .limit(1);
  if (!row) throw errors.notFound();
  if (row.link.blockedAt) throw errors.linkBlocked();
  const { app, link, participant: p } = row;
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
