import { DISPLAY_NAME_MAX, PERSONAL_SPACE_NAME } from "@ourkit/schema";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { authIdentities, spaceMembers, spaces, users } from "../db/schema";

export type Provider = "kakao" | "dev" | "review";

export function toMe(u: typeof users.$inferSelect) {
  return { id: u.id, displayName: u.displayName, avatarUrl: u.avatarUrl };
}

export function normalizeDisplayName(name: string | null | undefined, fallback: string) {
  const trimmed = (name ?? "").trim();
  return (trimmed || fallback).slice(0, DISPLAY_NAME_MAX);
}

class IdentityRace extends Error {}

/**
 * 로그인 수단으로 사용자를 찾고, 없으면 새로 만듭니다.
 * 새 사용자는 한 트랜잭션 안에서 사용자·로그인 수단·1인 공간('내 공간')을 함께 만듭니다.
 */
export async function findOrCreateUser(
  db: Db,
  input: {
    provider: Provider;
    providerUserId: string;
    displayName: string;
    avatarUrl: string | null;
  },
  now: Date,
): Promise<{ user: typeof users.$inferSelect; created: boolean }> {
  const existing = await findByIdentity(db, input.provider, input.providerUserId);
  if (existing) return { user: existing, created: false };

  try {
    const user = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          displayName: input.displayName,
          avatarUrl: input.avatarUrl,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      if (!user) throw new Error("사용자 생성 실패");

      const inserted = await tx
        .insert(authIdentities)
        .values({
          userId: user.id,
          provider: input.provider,
          providerUserId: input.providerUserId,
          createdAt: now,
        })
        .onConflictDoNothing()
        .returning({ id: authIdentities.id });
      // 동시에 같은 계정으로 첫 로그인한 경우: 이 트랜잭션은 되돌리고 먼저 만든 쪽을 씁니다.
      if (inserted.length === 0) throw new IdentityRace();

      const [space] = await tx
        .insert(spaces)
        .values({ name: PERSONAL_SPACE_NAME, ownerId: user.id, createdAt: now })
        .returning({ id: spaces.id });
      if (!space) throw new Error("공간 생성 실패");
      await tx
        .insert(spaceMembers)
        .values({ spaceId: space.id, userId: user.id, role: "owner", joinedAt: now });
      return user;
    });
    return { user, created: true };
  } catch (e) {
    if (!(e instanceof IdentityRace)) throw e;
    const again = await findByIdentity(db, input.provider, input.providerUserId);
    if (!again) throw new Error("사용자 조회 실패");
    return { user: again, created: false };
  }
}

async function findByIdentity(db: Db, provider: Provider, providerUserId: string) {
  const [row] = await db
    .select({ user: users })
    .from(authIdentities)
    .innerJoin(users, eq(users.id, authIdentities.userId))
    .where(
      and(eq(authIdentities.provider, provider), eq(authIdentities.providerUserId, providerUserId)),
    )
    .limit(1);
  return row?.user ?? null;
}

export async function getUser(db: Db, userId: string) {
  const [u] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return u ?? null;
}
