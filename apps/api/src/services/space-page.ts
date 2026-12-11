import {
  type PublicPage,
  type SpacePage,
  TOKEN_PATTERN,
  type UpdateSpacePageInput,
  isGroupSpace,
  webUrls,
} from "@ourkit/schema";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { Config } from "../config";
import type { DbOrTx } from "../db/client";
import { appLinks, apps, spaces } from "../db/schema";
import { HttpError, errors } from "../lib/http";
import { randomToken } from "../lib/tokens";
import { activeSurprise } from "./app-access";
import { linkPreviewOf } from "./link-preview";
import { requireMembership } from "./spaces";

/**
 * 공개 공간 대표 페이지(/p/…, 설계: docs/space-kinds-design.md 3장·9장).
 * 소유자가 켜면 주소가 생기고, 로그인 없이 그 공간의 열린 링크 앱 목록을 봅니다.
 */

const toPage = (token: string | null, config: Config): SpacePage => ({
  enabled: token !== null,
  url: token ? webUrls.page(config.webOrigin, token) : null,
});

const groupSpaceNoPage = () =>
  new HttpError(409, "public_space", "공개 페이지는 공개 공간에서만 만들 수 있어요.");

export async function getSpacePage(db: DbOrTx, spaceId: string, userId: string, config: Config) {
  const { space } = await requireMembership(db, spaceId, userId);
  if (isGroupSpace(space.kind)) throw groupSpaceNoPage();
  return toPage(space.pageToken, config);
}

export async function updateSpacePage(
  db: DbOrTx,
  spaceId: string,
  userId: string,
  input: UpdateSpacePageInput,
  config: Config,
) {
  const { space, role } = await requireMembership(db, spaceId, userId);
  if (isGroupSpace(space.kind)) throw groupSpaceNoPage();
  if (role !== "owner") throw errors.forbidden("공개 페이지는 공간 소유자만 바꿀 수 있어요.");
  const token = !input.enabled
    ? null
    : input.regenerate || !space.pageToken
      ? randomToken()
      : space.pageToken;
  if (token !== space.pageToken) {
    await db.update(spaces).set({ pageToken: token }).where(eq(spaces.id, space.id));
  }
  return toPage(token, config);
}

/** 로그인 없이 보는 공개 페이지. 링크가 꺼졌거나 신고로 닫혔거나 깜짝 숨김 중인 앱은 뺍니다. */
export async function getPublicPage(
  db: DbOrTx,
  token: string,
  config: Config,
  now: Date,
): Promise<PublicPage> {
  if (!TOKEN_PATTERN.test(token)) throw errors.notFound();
  const [space] = await db
    .select()
    .from(spaces)
    .where(and(eq(spaces.pageToken, token), eq(spaces.kind, "public"), isNull(spaces.deletedAt)))
    .limit(1);
  if (!space) throw errors.notFound();
  const rows = await db
    .select({ app: apps, token: appLinks.token })
    .from(apps)
    .innerJoin(
      appLinks,
      and(eq(appLinks.appId, apps.id), eq(appLinks.enabled, true), isNull(appLinks.blockedAt)),
    )
    .where(and(eq(apps.spaceId, space.id), isNull(apps.deletedAt)))
    .orderBy(desc(apps.createdAt), asc(apps.id));
  return {
    spaceName: space.name,
    apps: rows
      .filter((r) => !activeSurprise(r.app, now))
      .map((r) => ({ ...linkPreviewOf(r.app), url: webUrls.link(config.webOrigin, r.token) })),
  };
}
