import {
  type GroupSpaceKind,
  INVITE_TTL_DAYS,
  MAX_SPACE_MEMBERS,
  type SpaceKind,
  isGroupSpace,
} from "@ourkit/schema";
import { and, asc, count, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { apps, spaceInvites, spaceMembers, spaces, users } from "../db/schema";
import { HttpError, errors, iso } from "../lib/http";
import { hashToken, isUuid, randomToken } from "../lib/tokens";
import { onMemberLeft } from "./apps";

const DAY_MS = 24 * 60 * 60 * 1000;

const spaceFull = () =>
  new HttpError(409, "space_full", `공간 인원이 가득 찼습니다 (최대 ${MAX_SPACE_MEMBERS}명).`);
/** 공개 공간은 초대 대신 링크로 참여합니다(설계: docs/space-kinds-design.md). */
const publicSpaceNoInvite = () =>
  new HttpError(403, "public_space", "공개 공간은 초대 대신 링크로 함께해요.");
const inviteInvalid = () =>
  new HttpError(404, "invite_invalid", "초대 링크가 만료되었거나 취소되었습니다.");

const activeMember = (spaceId: string, userId: string) =>
  and(
    eq(spaceMembers.spaceId, spaceId),
    eq(spaceMembers.userId, userId),
    isNull(spaceMembers.leftAt),
  );

async function countActiveMembers(db: DbOrTx, spaceId: string) {
  const [r] = await db
    .select({ n: count() })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.spaceId, spaceId), isNull(spaceMembers.leftAt)));
  return r?.n ?? 0;
}

/**
 * 공간 접근의 유일한 관문. 삭제되지 않은 공간의 현재 멤버가 아니면 404 입니다.
 * (존재 여부를 숨기려고 403 대신 404)
 */
export async function requireMembership(db: DbOrTx, spaceId: string, userId: string) {
  if (!isUuid(spaceId)) throw errors.notFound();
  const [row] = await db
    .select({ space: spaces, role: spaceMembers.role })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(and(activeMember(spaceId, userId), isNull(spaces.deletedAt)))
    .limit(1);
  if (!row) throw errors.notFound();
  return row;
}

/** 공간 안에 지우지 않은 앱 수(홈 화면 공간 타일의 "앱 N개"). */
async function countApps(db: DbOrTx, spaceIds: string[]) {
  if (spaceIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ spaceId: apps.spaceId, n: count() })
    .from(apps)
    .where(and(inArray(apps.spaceId, spaceIds), isNull(apps.deletedAt)))
    .groupBy(apps.spaceId);
  return new Map(rows.map((r) => [r.spaceId, r.n]));
}

function toSpaceDto(
  s: typeof spaces.$inferSelect,
  role: "owner" | "member",
  memberCount: number,
  appCount: number,
) {
  return {
    id: s.id,
    name: s.name,
    kind: s.kind,
    ownerId: s.ownerId,
    myRole: role,
    memberCount,
    appCount,
    createdAt: iso(s.createdAt),
  };
}

export async function listSpaces(db: Db, userId: string) {
  const rows = await db
    .select({ space: spaces, role: spaceMembers.role })
    .from(spaceMembers)
    .innerJoin(spaces, eq(spaces.id, spaceMembers.spaceId))
    .where(
      and(eq(spaceMembers.userId, userId), isNull(spaceMembers.leftAt), isNull(spaces.deletedAt)),
    )
    .orderBy(asc(spaceMembers.joinedAt), asc(spaceMembers.userId));
  if (rows.length === 0) return [];

  const counts = await db
    .select({ spaceId: spaceMembers.spaceId, n: count() })
    .from(spaceMembers)
    .where(
      and(
        inArray(
          spaceMembers.spaceId,
          rows.map((r) => r.space.id),
        ),
        isNull(spaceMembers.leftAt),
      ),
    )
    .groupBy(spaceMembers.spaceId);
  const byId = new Map(counts.map((c) => [c.spaceId, c.n]));
  const appsById = await countApps(
    db,
    rows.map((r) => r.space.id),
  );
  return rows.map((r) =>
    toSpaceDto(r.space, r.role, byId.get(r.space.id) ?? 0, appsById.get(r.space.id) ?? 0),
  );
}

export async function getSpace(db: Db, spaceId: string, userId: string) {
  const { space, role } = await requireMembership(db, spaceId, userId);
  const appCount = (await countApps(db, [spaceId])).get(spaceId) ?? 0;
  return toSpaceDto(space, role, await countActiveMembers(db, spaceId), appCount);
}

export async function createSpace(
  db: Db,
  userId: string,
  input: { name: string; kind: SpaceKind },
  now: Date,
) {
  return db.transaction(async (tx) => {
    const [space] = await tx
      .insert(spaces)
      .values({ name: input.name, kind: input.kind, ownerId: userId, createdAt: now })
      .returning();
    if (!space) throw new Error("공간 생성 실패");
    await tx
      .insert(spaceMembers)
      .values({ spaceId: space.id, userId, role: "owner", joinedAt: now });
    return toSpaceDto(space, "owner", 1, 0);
  });
}

/**
 * 이름·종류 바꾸기는 소유자만. 종류는 함께 쓰는 공간끼리(커플·친구·가족)만 바꿉니다.
 * 함께 쓰는 공간 ↔ 공개 공간은 멤버·링크 처리가 달라 바꾸지 않습니다.
 */
export async function updateSpace(
  db: Db,
  spaceId: string,
  userId: string,
  input: { name?: string; kind?: GroupSpaceKind },
) {
  const { space, role } = await requireMembership(db, spaceId, userId);
  if (role !== "owner") throw errors.forbidden("공간 이름·종류는 소유자만 바꿀 수 있습니다.");
  if (input.kind !== undefined && !isGroupSpace(space.kind)) {
    throw new HttpError(409, "public_space", "공개 공간은 종류를 바꿀 수 없어요.");
  }
  await db.update(spaces).set({ name: input.name, kind: input.kind }).where(eq(spaces.id, spaceId));
  return getSpace(db, spaceId, userId);
}

export async function listMembers(db: Db, spaceId: string, userId: string) {
  await requireMembership(db, spaceId, userId);
  const rows = await db
    .select({
      userId: spaceMembers.userId,
      displayName: users.displayName,
      avatarUrl: users.avatarUrl,
      role: spaceMembers.role,
      joinedAt: spaceMembers.joinedAt,
    })
    .from(spaceMembers)
    .innerJoin(users, eq(users.id, spaceMembers.userId))
    .where(and(eq(spaceMembers.spaceId, spaceId), isNull(spaceMembers.leftAt)))
    .orderBy(asc(spaceMembers.joinedAt), asc(spaceMembers.userId));
  return rows.map((r) => ({ ...r, joinedAt: iso(r.joinedAt) }));
}

/**
 * 공간 나가기. 기록은 남기고 left_at 만 채웁니다.
 * 소유자가 나가면 가장 먼저 들어온 멤버에게 소유권을 넘기고, 마지막 한 명이면 공간을 삭제(soft delete)합니다.
 */
export async function leaveSpace(db: Db, spaceId: string, userId: string, now: Date) {
  if (!isUuid(spaceId)) throw errors.notFound();
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ id: spaces.id })
      .from(spaces)
      .where(and(eq(spaces.id, spaceId), isNull(spaces.deletedAt)))
      .for("update");
    if (!locked) throw errors.notFound();
    const { role } = await requireMembership(tx, spaceId, userId);

    await tx
      .update(spaceMembers)
      .set({ leftAt: now, role: "member" })
      .where(activeMember(spaceId, userId));

    const [next] = await tx
      .select({ userId: spaceMembers.userId })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), isNull(spaceMembers.leftAt)))
      .orderBy(asc(spaceMembers.joinedAt), asc(spaceMembers.userId))
      .limit(1);

    if (!next) {
      await tx.update(spaces).set({ deletedAt: now }).where(eq(spaces.id, spaceId));
      await tx
        .update(spaceInvites)
        .set({ revokedAt: now })
        .where(and(eq(spaceInvites.spaceId, spaceId), isNull(spaceInvites.revokedAt)));
      return { spaceDeleted: true, newOwnerId: null };
    }

    let ownerId: string;
    if (role === "owner") {
      await tx.update(spaces).set({ ownerId: next.userId }).where(eq(spaces.id, spaceId));
      await tx
        .update(spaceMembers)
        .set({ role: "owner" })
        .where(activeMember(spaceId, next.userId));
      ownerId = next.userId;
    } else {
      const [sp] = await tx
        .select({ ownerId: spaces.ownerId })
        .from(spaces)
        .where(eq(spaces.id, spaceId));
      ownerId = sp?.ownerId ?? next.userId;
    }
    // 나간 사람의 편집자 권한을 지우고, 그 사람이 만든 앱은 공간 소유자에게 넘깁니다.
    await onMemberLeft(tx, spaceId, userId, ownerId);
    return { spaceDeleted: false, newOwnerId: role === "owner" ? ownerId : null };
  });
}

// ── 초대 ────────────────────────────────────────────────

/** 초대 만들기: 모든 멤버가 가능. 원문 토큰은 응답으로 한 번만 돌려주고 DB 에는 해시만 저장합니다. */
export async function createInvite(db: Db, spaceId: string, userId: string, now: Date) {
  const { space } = await requireMembership(db, spaceId, userId);
  if (!isGroupSpace(space.kind)) throw publicSpaceNoInvite();
  if ((await countActiveMembers(db, spaceId)) >= MAX_SPACE_MEMBERS) throw spaceFull();
  const token = randomToken();
  const expiresAt = new Date(now.getTime() + INVITE_TTL_DAYS * DAY_MS);
  const [row] = await db
    .insert(spaceInvites)
    .values({ spaceId, tokenHash: hashToken(token), createdBy: userId, createdAt: now, expiresAt })
    .returning({ id: spaceInvites.id });
  if (!row) throw new Error("초대 생성 실패");
  return { id: row.id, token, expiresAt };
}

/** 초대 취소: 소유자 또는 초대를 만든 사람만. */
export async function revokeInvite(
  db: Db,
  spaceId: string,
  inviteId: string,
  userId: string,
  now: Date,
) {
  const { role } = await requireMembership(db, spaceId, userId);
  if (!isUuid(inviteId)) throw errors.notFound();
  const [inv] = await db
    .select()
    .from(spaceInvites)
    .where(and(eq(spaceInvites.id, inviteId), eq(spaceInvites.spaceId, spaceId)))
    .limit(1);
  if (!inv) throw errors.notFound();
  if (role !== "owner" && inv.createdBy !== userId) {
    throw errors.forbidden("초대는 소유자나 만든 사람만 취소할 수 있습니다.");
  }
  await db
    .update(spaceInvites)
    .set({ revokedAt: now })
    .where(and(eq(spaceInvites.id, inviteId), isNull(spaceInvites.revokedAt)));
}

async function findValidInvite(db: DbOrTx, token: string, now: Date) {
  const [row] = await db
    .select({ invite: spaceInvites, space: spaces })
    .from(spaceInvites)
    .innerJoin(spaces, eq(spaces.id, spaceInvites.spaceId))
    .where(
      and(
        eq(spaceInvites.tokenHash, hashToken(token)),
        isNull(spaceInvites.revokedAt),
        gt(spaceInvites.expiresAt, now),
        isNull(spaces.deletedAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** 로그인 전에도 볼 수 있는 초대 미리보기. 토큰을 아는 사람에게만 공간 이름과 인원을 보여 줍니다. */
export async function previewInvite(db: Db, token: string, now: Date) {
  const found = await findValidInvite(db, token, now);
  if (!found) throw inviteInvalid();
  const [inviter] = await db
    .select({ displayName: users.displayName })
    .from(users)
    .where(eq(users.id, found.invite.createdBy))
    .limit(1);
  return {
    spaceName: found.space.name,
    memberCount: await countActiveMembers(db, found.space.id),
    maxMembers: MAX_SPACE_MEMBERS,
    invitedBy: inviter?.displayName ?? "",
    expiresAt: iso(found.invite.expiresAt),
  };
}

/**
 * 초대 수락. 공간 행을 FOR UPDATE 로 잠가 동시 수락에서도 인원 제한을 지킵니다.
 * 이미 멤버면 그대로 성공(멱등), 나갔던 사람은 같은 행을 되살립니다.
 */
export async function acceptInvite(db: Db, token: string, userId: string, now: Date) {
  return db.transaction(async (tx) => {
    const found = await findValidInvite(tx, token, now);
    if (!found) throw inviteInvalid();
    if (!isGroupSpace(found.space.kind)) throw publicSpaceNoInvite();
    const spaceId = found.space.id;

    const [locked] = await tx
      .select({ id: spaces.id })
      .from(spaces)
      .where(and(eq(spaces.id, spaceId), isNull(spaces.deletedAt)))
      .for("update");
    if (!locked) throw inviteInvalid();

    const [existing] = await tx
      .select({ leftAt: spaceMembers.leftAt })
      .from(spaceMembers)
      .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)))
      .limit(1);
    if (existing && existing.leftAt === null) return { spaceId, alreadyMember: true };

    if ((await countActiveMembers(tx, spaceId)) >= MAX_SPACE_MEMBERS) throw spaceFull();

    if (existing) {
      await tx
        .update(spaceMembers)
        .set({ leftAt: null, role: "member", joinedAt: now })
        .where(and(eq(spaceMembers.spaceId, spaceId), eq(spaceMembers.userId, userId)));
    } else {
      await tx.insert(spaceMembers).values({ spaceId, userId, role: "member", joinedAt: now });
    }
    return { spaceId, alreadyMember: false };
  });
}
