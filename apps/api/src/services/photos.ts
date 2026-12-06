import { PHOTO_MAX_BYTES, PHOTO_SPACE_MAX, type PhotoInfo, type PhotoType } from "@ourkit/schema";
import { and, asc, count, eq, isNull } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { appRecords, users } from "../db/schema";
import { errors, iso } from "../lib/http";
import { type PhotoStore, PhotoStoreFullError, type StoredPhoto } from "../lib/photo-store";
import { isUuid } from "../lib/tokens";
import type { AppAccess, MemberPrincipal } from "./app-access";
import { checkRecordQuota, lockApp, requireHtml } from "./records";

/**
 * 사진(⑤, 설계 11장). 바이트는 PhotoStore(운영은 Workers KV)에, 정보는 예약 컬렉션 _photos 에 둡니다.
 * - HTML 앱만, 공간 멤버만(링크 참여자 403). 다른 공간·다른 앱의 사진 id 는 404.
 * - 모든 조회는 app_id·space_id·collection 을 함께 겁니다. 저장소 키에도 공간과 앱이 들어갑니다.
 * - 지우기는 올린 사람과 앱 만든 사람.
 */
export const PHOTO_COLLECTION = "_photos";

export const photoKey = (a: Pick<AppAccess, "spaceId" | "appId">, id: string) =>
  `photo/${a.spaceId}/${a.appId}/${id}`;

function member(a: AppAccess): MemberPrincipal {
  requireHtml(a);
  if (a.principal.kind !== "member") {
    throw errors.forbidden("사진은 공간 멤버만 올리고 볼 수 있어요.");
  }
  return a.principal;
}

function storeOf(store: PhotoStore | null): PhotoStore {
  if (!store) throw errors.unavailable("사진 저장소가 아직 준비되지 않았어요.");
  return store;
}

/** 첫 바이트로 이미지 종류를 알아냅니다. 올린 쪽이 말한 종류는 믿지 않습니다. */
export function sniffPhotoType(b: Uint8Array): PhotoType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return "image/png";
  const ascii = (from: number, to: number) => String.fromCharCode(...b.subarray(from, to));
  if (b.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  return null;
}

const where = (a: AppAccess, id?: string) =>
  and(
    eq(appRecords.appId, a.appId),
    eq(appRecords.spaceId, a.spaceId),
    eq(appRecords.collection, PHOTO_COLLECTION),
    isNull(appRecords.deletedAt),
    id === undefined ? undefined : eq(appRecords.id, id),
  );

async function findPhoto(db: DbOrTx, a: AppAccess, id: string) {
  if (!isUuid(id)) throw errors.notFound();
  const [row] = await db
    .select({ id: appRecords.id, authorUserId: appRecords.authorUserId })
    .from(appRecords)
    .where(where(a, id))
    .limit(1);
  if (!row) throw errors.notFound();
  return row;
}

export async function uploadPhoto(
  db: Db,
  photos: PhotoStore | null,
  a: AppAccess,
  bytes: Uint8Array,
  now: Date,
): Promise<{ id: string }> {
  const me = member(a);
  const store = storeOf(photos);
  if (bytes.length > PHOTO_MAX_BYTES) throw errors.tooLarge("사진은 1MB까지 올릴 수 있어요.");
  const type = sniffPhotoType(bytes);
  if (!type) throw errors.badRequest("JPEG·PNG·WebP 사진만 올릴 수 있어요.");

  // 정보를 먼저 넣어 한도를 지키고, 저장에 실패하면 되돌립니다.
  const id = await db.transaction(async (tx) => {
    await lockApp(tx, a);
    await checkRecordQuota(tx, a);
    const [{ n } = { n: 0 }] = await tx
      .select({ n: count() })
      .from(appRecords)
      .where(
        and(
          eq(appRecords.spaceId, a.spaceId),
          eq(appRecords.collection, PHOTO_COLLECTION),
          isNull(appRecords.deletedAt),
        ),
      );
    if (n >= PHOTO_SPACE_MAX) {
      throw errors.quota(`공간 하나에는 사진을 ${PHOTO_SPACE_MAX}장까지 둘 수 있어요.`);
    }
    const [row] = await tx
      .insert(appRecords)
      .values({
        appId: a.appId,
        spaceId: a.spaceId,
        collection: PHOTO_COLLECTION,
        authorUserId: me.userId,
        authorParticipantId: null,
        data: { type, size: bytes.length },
        createdAt: now,
        updatedAt: now,
      })
      .returning({ id: appRecords.id });
    if (!row) throw errors.unavailable();
    return row.id;
  });

  try {
    await store.put(photoKey(a, id), { bytes, type });
  } catch (e) {
    await db.delete(appRecords).where(where(a, id));
    if (e instanceof PhotoStoreFullError) {
      throw errors.quota("오늘은 사진을 더 올릴 수 없어요. 내일 다시 올려 주세요.");
    }
    throw errors.unavailable("사진을 저장하지 못했어요. 조금 뒤에 다시 올려 주세요.");
  }
  return { id };
}

export async function getPhoto(
  db: Db,
  photos: PhotoStore | null,
  a: AppAccess,
  id: string,
): Promise<StoredPhoto> {
  member(a);
  const store = storeOf(photos);
  await findPhoto(db, a, id);
  const p = await store.get(photoKey(a, id));
  if (!p) throw errors.notFound();
  return p;
}

/** 이 앱의 사진 목록(오래된 것부터). 공간 한도가 200장이라 한 번에 모두 돌려줍니다. */
export async function listPhotos(db: Db, a: AppAccess): Promise<{ photos: PhotoInfo[] }> {
  const me = member(a);
  const rows = await db
    .select({ rec: appRecords, name: users.displayName })
    .from(appRecords)
    .leftJoin(users, eq(users.id, appRecords.authorUserId))
    .where(where(a))
    .orderBy(asc(appRecords.createdAt), asc(appRecords.id))
    .limit(PHOTO_SPACE_MAX);
  return {
    photos: rows.map(({ rec, name }) => {
      const mine = rec.authorUserId === me.userId;
      return {
        id: rec.id,
        type: String(rec.data.type ?? ""),
        size: Number(rec.data.size ?? 0),
        author: { name: name ?? "알 수 없음", isMe: mine },
        canRemove: mine || me.appRole === "creator",
        createdAt: iso(rec.createdAt),
      };
    }),
  };
}

export async function removePhoto(
  db: Db,
  photos: PhotoStore | null,
  a: AppAccess,
  id: string,
  now: Date,
) {
  const me = member(a);
  const store = storeOf(photos);
  const row = await findPhoto(db, a, id);
  if (row.authorUserId !== me.userId && me.appRole !== "creator") {
    throw errors.forbidden("사진은 올린 사람과 앱 만든 사람만 지울 수 있어요.");
  }
  await db.update(appRecords).set({ deletedAt: now, updatedAt: now }).where(where(a, id));
  await store.delete(photoKey(a, id)).catch(() => {});
  return { ok: true as const };
}

/**
 * 사진 정보를 지움 표시하고 저장소에서도 지웁니다. 저장소 지우기가 실패해도 정보는 이미 지운 상태라
 * 다시 보이지 않습니다(남은 바이트는 키에 공간·앱이 들어 있어 나중에 찾아 지울 수 있음).
 */
async function removePhotosWhere(
  db: Db,
  photos: PhotoStore | null,
  scope: { spaceId: string; appId?: string },
  now: Date,
) {
  const rows = await db
    .update(appRecords)
    .set({ deletedAt: now, updatedAt: now })
    .where(
      and(
        scope.appId === undefined ? undefined : eq(appRecords.appId, scope.appId),
        eq(appRecords.spaceId, scope.spaceId),
        eq(appRecords.collection, PHOTO_COLLECTION),
        isNull(appRecords.deletedAt),
      ),
    )
    .returning({ id: appRecords.id, appId: appRecords.appId });
  if (!photos) return;
  for (const r of rows) {
    await photos.delete(photoKey({ spaceId: scope.spaceId, appId: r.appId }, r.id)).catch(() => {});
  }
}

/** 앱을 지울 때: 그 앱의 사진. */
export const removeAppPhotos = (
  db: Db,
  photos: PhotoStore | null,
  app: { appId: string; spaceId: string },
  now: Date,
) => removePhotosWhere(db, photos, app, now);

/** 마지막 멤버가 나가 공간이 지워질 때: 그 공간 모든 앱의 사진. */
export const removeSpacePhotos = (db: Db, photos: PhotoStore | null, spaceId: string, now: Date) =>
  removePhotosWhere(db, photos, { spaceId }, now);
