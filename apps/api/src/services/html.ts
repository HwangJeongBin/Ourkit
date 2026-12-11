import {
  HTML_MAX_BYTES,
  HTML_VERSIONS_KEPT,
  type HtmlSecrets,
  RUN_TICKET_TTL_MS,
  type RestoreHtmlInput,
  SPACE_HTML_MAX_BYTES,
  type UploadHtmlInput,
  extractSecrets,
  htmlLinkShareable,
  usesLocalStorage,
  utf8Bytes,
} from "@ourkit/schema";
import { and, desc, eq, isNull, notInArray, sql } from "drizzle-orm";
import type { Db, DbOrTx } from "../db/client";
import { appHtmlVersions, appLinks, apps, spaces, users } from "../db/schema";
import { gunzipText, gzipText } from "../lib/gzip";
import { HttpError, errors, iso } from "../lib/http";
import { signRunTicket, verifyRunTicket } from "../lib/run-ticket";
import { hashToken, isUuid } from "../lib/tokens";
import {
  type AppAccess,
  type MemberPrincipal,
  type Principal,
  blockSurpriseHero,
  isManager,
  resolveLinkAccess,
  resolveMemberAccess,
  resolveParticipantById,
} from "./app-access";
import { getLocal } from "./records";

/**
 * HTML 앱(2단계)의 저장·버전 관리.
 * 모든 버전 쿼리는 resolveMemberAccess 가 돌려준 appId 와 spaceId 를 함께 조건으로 겁니다.
 */

type Access = AppAccess<MemberPrincipal>;

export interface PreparedHtml {
  html: string;
  secrets: HtmlSecrets | null;
  gz: Uint8Array;
  size: number;
  sha256: string;
  usesLocalStorage: boolean;
}

/** 크기를 확인하고 비밀 블록을 떼어 낸 뒤 압축합니다. */
export async function prepareHtml(source: string): Promise<PreparedHtml> {
  if (utf8Bytes(source) > HTML_MAX_BYTES) {
    throw errors.tooLarge("HTML 파일이 너무 커요. 1MB 이하로 줄여 주세요.");
  }
  const r = extractSecrets(source);
  if (!r.ok) throw errors.badRequest(r.message);
  return {
    html: r.html,
    secrets: r.secrets,
    gz: await gzipText(r.html),
    size: utf8Bytes(r.html),
    sha256: hashToken(r.html),
    usesLocalStorage: usesLocalStorage(r.html),
  };
}

const EMPTY_SECRETS: HtmlSecrets = { answers: {}, locked: {} };

/** 공간의 HTML 총량(지운 앱 제외)에 새 버전을 더해도 한도 안인지 확인합니다. */
async function checkSpaceQuota(tx: DbOrTx, spaceId: string, adding: number) {
  const [row] = await tx
    .select({ total: sql<number>`coalesce(sum(${appHtmlVersions.storedSize}), 0)::int` })
    .from(appHtmlVersions)
    .innerJoin(
      apps,
      and(eq(apps.id, appHtmlVersions.appId), eq(apps.spaceId, appHtmlVersions.spaceId)),
    )
    .where(and(eq(appHtmlVersions.spaceId, spaceId), isNull(apps.deletedAt)));
  if ((row?.total ?? 0) + adding > SPACE_HTML_MAX_BYTES) {
    throw errors.quota(
      "이 공간에 올린 HTML이 너무 많아요(20MB). 쓰지 않는 HTML 앱을 지운 뒤 다시 올려 주세요.",
    );
  }
}

/** 새 버전을 넣습니다(앱 행은 호출한 쪽이 맞춥니다). */
export async function insertHtmlVersion(
  tx: DbOrTx,
  where: { appId: string; spaceId: string },
  userId: string,
  p: PreparedHtml,
  now: Date,
  id: string = crypto.randomUUID(),
) {
  await checkSpaceQuota(tx, where.spaceId, p.gz.byteLength);
  await tx.insert(appHtmlVersions).values({
    id,
    appId: where.appId,
    spaceId: where.spaceId,
    html: p.gz,
    size: p.size,
    storedSize: p.gz.byteLength,
    sha256: p.sha256,
    secrets: p.secrets,
    createdBy: userId,
    createdAt: now,
  });
  return id;
}

/** 최근 HTML_VERSIONS_KEPT 개와 지금 버전만 남기고 지웁니다. */
async function pruneVersions(tx: DbOrTx, a: Access, currentId: string) {
  const keep = await tx
    .select({ id: appHtmlVersions.id })
    .from(appHtmlVersions)
    .where(and(eq(appHtmlVersions.appId, a.appId), eq(appHtmlVersions.spaceId, a.spaceId)))
    .orderBy(desc(appHtmlVersions.createdAt), desc(appHtmlVersions.id))
    .limit(HTML_VERSIONS_KEPT);
  const ids = [...new Set([currentId, ...keep.map((k) => k.id)])];
  await tx
    .delete(appHtmlVersions)
    .where(
      and(
        eq(appHtmlVersions.appId, a.appId),
        eq(appHtmlVersions.spaceId, a.spaceId),
        notInArray(appHtmlVersions.id, ids),
      ),
    );
}

async function requireHtmlManager(db: DbOrTx, appId: string, userId: string, now: Date) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  if (a.engine !== "html") throw errors.notFound();
  if (!isManager(a.principal)) {
    throw errors.forbidden("HTML은 만든 사람과 편집자만 바꿀 수 있습니다.");
  }
  return a;
}

const conflict = () =>
  errors.conflict("그사이 다른 사람이 이 앱을 고쳤어요. 새로 불러온 뒤 다시 올려 주세요.");

const countSecrets = (s: HtmlSecrets) => ({
  answerCount: Object.keys(s.answers).length,
  lockedCount: Object.keys(s.locked).length,
});

/** 새 HTML 로 덮어씁니다. 비밀 블록이 없으면 이전 비밀을 그대로 둡니다. */
export async function uploadHtml(
  db: Db,
  appId: string,
  userId: string,
  input: UploadHtmlInput,
  now: Date,
) {
  const a = await requireHtmlManager(db, appId, userId, now);
  // 공개 공간은 링크로 누구나 쓰므로, 직접 만든 코드는 별도 실행 주소(4-4)가 생길 때까지 받지 않습니다.
  const [space] = await db
    .select({ kind: spaces.kind })
    .from(spaces)
    .where(eq(spaces.id, a.spaceId))
    .limit(1);
  if (space?.kind === "public") {
    throw new HttpError(
      403,
      "public_space",
      "공개 공간의 앱은 아직 코드를 바꿀 수 없어요. 직접 만든 앱 공개는 곧 열려요.",
    );
  }
  const p = await prepareHtml(input.html);
  const secrets = p.secrets ?? (a.app.privateConfig as HtmlSecrets);
  const updated = await db.transaction(async (tx) => {
    const versionId = await insertHtmlVersion(tx, a, userId, p, now);
    const [row] = await tx
      .update(apps)
      .set({
        config: {
          ...a.app.config,
          versionId,
          source: "user",
          usesLocalStorage: p.usesLocalStorage,
        },
        privateConfig: secrets,
        version: sql`${apps.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(apps.id, a.appId),
          eq(apps.spaceId, a.spaceId),
          eq(apps.version, input.version),
          isNull(apps.deletedAt),
        ),
      )
      .returning();
    if (!row) throw conflict();
    // 기본 템플릿을 사용자가 고쳐 올리면 링크 공개 규칙이 바뀌므로 열린 링크를 닫습니다.
    if (a.app.config.source !== "user") {
      await tx
        .update(appLinks)
        .set({ enabled: false, updatedAt: now })
        .where(eq(appLinks.appId, a.appId));
    }
    await pruneVersions(tx, a, versionId);
    return row;
  });
  return {
    app: updated,
    secrets: p.secrets ? ("replaced" as const) : ("kept" as const),
    ...countSecrets(secrets),
    usesLocalStorage: p.usesLocalStorage,
  };
}

/** 이전 버전으로 되돌립니다. 그 버전을 올릴 때 떼어 낸 비밀이 있으면 함께 되돌립니다. */
export async function restoreHtmlVersion(
  db: Db,
  appId: string,
  userId: string,
  versionId: string,
  input: RestoreHtmlInput,
  now: Date,
) {
  const a = await requireHtmlManager(db, appId, userId, now);
  if (!isUuid(versionId)) throw errors.notFound();
  const v = await findVersion(db, a, versionId);
  const html = await gunzipText(v.html);
  const [row] = await db
    .update(apps)
    .set({
      config: { ...a.app.config, versionId: v.id, usesLocalStorage: usesLocalStorage(html) },
      ...(v.secrets && { privateConfig: v.secrets }),
      version: sql`${apps.version} + 1`,
      updatedAt: now,
    })
    .where(
      and(
        eq(apps.id, a.appId),
        eq(apps.spaceId, a.spaceId),
        eq(apps.version, input.version),
        isNull(apps.deletedAt),
      ),
    )
    .returning();
  if (!row) throw conflict();
  return row;
}

async function findVersion(db: DbOrTx, where: { appId: string; spaceId: string }, id: string) {
  const [v] = await db
    .select()
    .from(appHtmlVersions)
    .where(
      and(
        eq(appHtmlVersions.id, id),
        eq(appHtmlVersions.appId, where.appId),
        eq(appHtmlVersions.spaceId, where.spaceId),
      ),
    )
    .limit(1);
  if (!v) throw errors.notFound();
  return v;
}

/** 실행용: 앱의 한 버전 HTML(비밀 블록을 뗀 것). 권한 확인은 호출한 쪽(실행 표)이 합니다. */
export async function loadHtml(
  db: DbOrTx,
  where: { appId: string; spaceId: string },
  versionId: string,
) {
  if (!isUuid(versionId)) throw errors.notFound();
  return gunzipText((await findVersion(db, where, versionId)).html);
}

/** 지금 버전의 HTML(편집·내려받기용). 만든 사람·편집자만 */
export async function getHtmlSource(db: Db, appId: string, userId: string, now: Date) {
  const a = await requireHtmlManager(db, appId, userId, now);
  const versionId = String(a.app.config.versionId ?? "");
  return { versionId, html: await loadHtml(db, a, versionId) };
}

export async function listHtmlVersions(db: Db, appId: string, userId: string, now: Date) {
  const a = await requireHtmlManager(db, appId, userId, now);
  const rows = await db
    .select({
      id: appHtmlVersions.id,
      size: appHtmlVersions.size,
      createdAt: appHtmlVersions.createdAt,
      userId: appHtmlVersions.createdBy,
      name: users.displayName,
    })
    .from(appHtmlVersions)
    .leftJoin(users, eq(users.id, appHtmlVersions.createdBy))
    .where(and(eq(appHtmlVersions.appId, a.appId), eq(appHtmlVersions.spaceId, a.spaceId)))
    .orderBy(desc(appHtmlVersions.createdAt), desc(appHtmlVersions.id));
  return rows.map((r) => ({
    id: r.id,
    size: r.size,
    createdAt: iso(r.createdAt),
    createdBy: r.userId && r.name ? { userId: r.userId, name: r.name } : null,
    current: r.id === a.app.config.versionId,
  }));
}

export { EMPTY_SECRETS };

// ── 실행(2-2) ──────────────────────────────────────────────

/** 공간 멤버에게 지금 버전의 실행 표를 줍니다. */
export async function issueRunTicket(
  db: Db,
  appId: string,
  userId: string,
  secret: string,
  now: Date,
) {
  const a = await resolveMemberAccess(db, appId, userId, now);
  if (a.engine !== "html") throw errors.notFound();
  const versionId = String(a.app.config.versionId ?? "");
  const exp = now.getTime() + RUN_TICKET_TTL_MS;
  const ticket = signRunTicket(secret, {
    appId: a.appId,
    spaceId: a.spaceId,
    versionId,
    viewer: { kind: "member", userId },
    exp,
  });
  return { ticket, expiresAt: new Date(exp).toISOString() };
}

/**
 * 링크 참여자에게 실행 표를 줍니다(설계 6장). 고치지 않은 기본 템플릿 앱만 링크로 열 수 있고,
 * 직접 올린 HTML 은 별도 실행 주소(도메인)를 마련할 때까지 막습니다.
 * 참여자는 지금 버전만 엽니다.
 */
export async function issueLinkRunTicket(
  db: Db,
  token: string,
  participantSecret: string | null,
  /** 로그인한 채 링크로 들어왔으면 그 사람(깜짝 숨김 주인공 막기) */
  userId: string | null | undefined,
  secret: string,
  now: Date,
) {
  const a = await resolveLinkAccess(db, token, participantSecret);
  blockSurpriseHero(a.app, userId, now);
  if (!isLinkRunnable(a)) throw errors.notFound();
  const exp = now.getTime() + RUN_TICKET_TTL_MS;
  const ticket = signRunTicket(secret, {
    appId: a.appId,
    spaceId: a.spaceId,
    versionId: String(a.app.config.versionId ?? ""),
    viewer: { kind: "participant", participantId: a.principal.participantId },
    exp,
  });
  return { ticket, expiresAt: new Date(exp).toISOString() };
}

/** 링크로 실행할 수 있는 HTML 앱: 고치지 않은 기본 템플릿(멤버끼리만 쓰는 것 빼고) */
export function isLinkRunnable(a: AppAccess) {
  return a.engine === "html" && htmlLinkShareable(a.app.config.source);
}

/**
 * 실행 표로 HTML 을 읽습니다. 위조·만료·권한 없음은 모두 404 입니다.
 * 표를 받은 뒤 공간을 나갔거나 앱이 지워졌으면 더는 열리지 않도록 접근 권한을 다시 확인합니다.
 * 참여자 표는 링크가 꺼졌거나 재발급됐거나, 앱이 직접 올린 HTML 로 바뀌었거나, 버전이 바뀌면 열리지 않습니다.
 */
export async function readRunTicket(db: Db, ticket: string, secret: string, now: Date) {
  const claims = verifyRunTicket(secret, ticket, now);
  if (!claims) throw errors.notFound();
  const v = claims.viewer;
  const a: AppAccess<Principal> =
    v.kind === "member"
      ? await resolveMemberAccess(db, claims.appId, v.userId, now)
      : await resolveParticipantById(db, claims.appId, v.participantId);
  if (a.engine !== "html" || a.spaceId !== claims.spaceId) throw errors.notFound();
  if (
    v.kind === "participant" &&
    (!isLinkRunnable(a) || claims.versionId !== String(a.app.config.versionId ?? ""))
  ) {
    throw errors.notFound();
  }
  const html = await loadHtml(db, a, claims.versionId);
  // 첫 내용은 표를 받은 사람 본인 것만 넣습니다(principal 은 표 안에 서명돼 있어 바꿀 수 없음).
  const local = await getLocal(db, a);
  return { title: a.app.title, html, local };
}
