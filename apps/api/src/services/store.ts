import {
  type AdminStoreDetail,
  type AdminStoreFilter,
  type AdminStoreItem,
  type AppTheme,
  DEFAULT_THEME,
  DELETED_USER_NAME,
  type MyStoreItem,
  REPORT_REASON_LABEL,
  type ReportInput,
  STORE_LIVE_MAX,
  STORE_PENDING_MAX,
  STORE_REPORT_HIDE,
  type StoreCandidate,
  type StoreItemStatus,
  type StoreResult,
  type StoreSubmitInput,
  TEMPLATE_CATEGORY_LABEL,
  type Template,
  type TemplateSummary,
  isUserMadeHtml,
  storeItemIdOf,
  storeTemplateId,
} from "@ourkit/schema";
import { and, desc, eq, gt, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { Db, DbOrTx } from "../db/client";
import {
  type StoreMeta,
  appHtmlVersions,
  apps,
  spaceMembers,
  spaces,
  storeItems,
  storeReports,
  users,
} from "../db/schema";
import { gunzipText } from "../lib/gzip";
import { HttpError, errors } from "../lib/http";
import { isUuid } from "../lib/tokens";
import { resolveMemberAccess } from "./app-access";
import { loadHtml, prepareHtml } from "./html";
import { templateUses } from "./template-uses";

/**
 * 스토어 2단계: 사용자가 만든 HTML 앱 올리기(설계 docs/store-stage2-design.md).
 * - 신청하면 그 순간의 코드 사본(비밀 블록은 이미 떼어 둔 것)만 복사합니다. 기록·사진·설정 값은 가지 않습니다.
 * - 운영자가 승인해야 스토어에 보입니다. 게시 중에 새 버전을 신청하면 승인될 때까지 예전 버전이 보입니다.
 */

type SubmitInput = z.output<typeof import("@ourkit/schema").StoreSubmitInput>;
type ItemRow = typeof storeItems.$inferSelect;

const LIVE: StoreItemStatus[] = ["approved", "hidden"];

const notUserMade = () =>
  errors.badRequest("직접 만든 HTML 앱만 스토어에 올릴 수 있어요. 기본 앱은 이미 스토어에 있어요.");

const metaOf = (r: ItemRow): StoreMeta => ({
  name: r.name,
  description: r.description,
  emoji: r.emoji,
  category: r.category,
  nick: r.nick,
  theme: r.theme,
});

/** 검수 중인 쪽 정보(없으면 게시 중인 쪽) */
const shownMeta = (r: ItemRow): StoreMeta => r.pendingMeta ?? metaOf(r);

const day = (d: Date) => d.toISOString().slice(0, 10);

function themeFor(source: unknown, emoji: string): AppTheme {
  const t = (source as { theme?: AppTheme } | null)?.theme;
  return { ...(t?.preset && t.accent ? t : DEFAULT_THEME), emoji };
}

// ── 신청하는 사람 ──

/** 올릴 수 있는 내 앱: 내가 만든, 지우지 않은, 지금 멤버인 공간의 직접 만든 HTML 앱 */
export async function listCandidates(db: Db, userId: string) {
  const rows = await db
    .select({
      id: apps.id,
      spaceId: apps.spaceId,
      spaceName: spaces.name,
      title: apps.title,
      engine: apps.engine,
      templateId: apps.templateId,
      config: apps.config,
      updatedAt: apps.updatedAt,
    })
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
    .where(and(eq(apps.creatorId, userId), eq(apps.engine, "html"), isNull(apps.deletedAt)))
    .orderBy(desc(apps.updatedAt))
    .limit(100);
  // 스토어에서 가져온 앱(u-…)은 남이 만든 것이라 빼요.
  const mine = rows.filter(
    (r) => isUserMadeHtml(r.engine, r.config) && !storeItemIdOf(r.templateId),
  );
  const versionIds = mine.map((r) => String(r.config.versionId ?? "")).filter(isUuid);
  const withSecrets = new Set(
    versionIds.length === 0
      ? []
      : (
          await db
            .select({ id: appHtmlVersions.id })
            .from(appHtmlVersions)
            .where(and(inArray(appHtmlVersions.id, versionIds), isNotNull(appHtmlVersions.secrets)))
        ).map((v) => v.id),
  );
  const items =
    mine.length === 0
      ? []
      : await db
          .select()
          .from(storeItems)
          .where(
            and(
              eq(storeItems.creatorId, userId),
              inArray(
                storeItems.sourceAppId,
                mine.map((m) => m.id),
              ),
            ),
          );
  const byApp = new Map(items.map((i) => [i.sourceAppId, i]));
  const [me] = await db.select({ name: users.displayName }).from(users).where(eq(users.id, userId));
  const out: StoreCandidate[] = mine.map((r) => {
    const item = byApp.get(r.id);
    const meta = item ? shownMeta(item) : null;
    return {
      appId: r.id,
      spaceId: r.spaceId,
      spaceName: r.spaceName,
      title: r.title,
      theme: (r.config.theme as AppTheme | undefined) ?? null,
      hasSecrets: withSecrets.has(String(r.config.versionId ?? "")),
      item:
        item && meta
          ? {
              id: item.id,
              status: item.status,
              pending: item.pendingHtml !== null,
              name: meta.name,
              description: meta.description,
              emoji: meta.emoji,
              category: meta.category,
              nick: meta.nick,
            }
          : null,
    };
  });
  return { items: out, defaultNick: me?.name ?? "" };
}

/**
 * 신청(처음이면 새 항목, 이미 있으면 새 버전). 원본 앱을 만든 사람만.
 * 한 사람 검수 중 STORE_PENDING_MAX 개, 게시(+첫 검수 중) STORE_LIVE_MAX 개까지.
 */
export async function submitToStore(
  db: Db,
  appId: string,
  userId: string,
  input: SubmitInput,
  now: Date,
): Promise<{ id: string; status: StoreItemStatus; isNew: boolean }> {
  const a = await resolveMemberAccess(db, appId, userId, now);
  if (a.engine !== "html" || !isUserMadeHtml(a.engine, a.app.config)) throw notUserMade();
  if (storeItemIdOf(a.app.templateId)) {
    throw errors.forbidden("스토어에서 가져온 앱은 다시 올릴 수 없어요. 직접 만든 앱만 올려요.");
  }
  if (a.app.creatorId !== userId) {
    throw errors.forbidden("앱을 만든 사람만 스토어에 올릴 수 있어요.");
  }
  // 지금 버전의 코드(비밀 블록은 올릴 때 이미 떼어 저장됨). 크기·형식 검사를 다시 돌립니다.
  const source = await loadHtml(db, a, String(a.app.config.versionId ?? ""));
  const p = await prepareHtml(source);
  const meta: StoreMeta = {
    name: input.name,
    description: input.description,
    emoji: input.emoji,
    category: input.category,
    nick: input.nick,
    theme: themeFor(a.app.config, input.emoji),
  };
  const pending = {
    pendingHtml: p.gz,
    pendingSize: p.size,
    pendingSha256: p.sha256,
    pendingMeta: meta,
    pendingAt: now,
    result: null,
    resultReason: null,
    resultAt: null,
    resultSeenAt: null,
    updatedAt: now,
  };

  return db.transaction(async (tx) => {
    // 한 사람의 신청을 차례로 처리해 한도를 두 번 넘지 않게 합니다.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
    const mine = await tx
      .select({
        id: storeItems.id,
        sourceAppId: storeItems.sourceAppId,
        status: storeItems.status,
        pending: sql<boolean>`${storeItems.pendingHtml} is not null`,
      })
      .from(storeItems)
      .where(eq(storeItems.creatorId, userId));
    const existing = mine.find((m) => m.sourceAppId === appId);
    const others = mine.filter((m) => m.id !== existing?.id);

    if (existing?.status === "hidden") {
      throw new HttpError(
        409,
        "store_hidden",
        "신고가 있어 잠시 숨겨 둔 앱이에요. 운영자가 확인한 뒤에 새 버전을 올릴 수 있어요.",
      );
    }
    if (others.filter((m) => m.pending).length >= STORE_PENDING_MAX && !existing?.pending) {
      throw new HttpError(
        429,
        "store_pending_max",
        `검수를 기다리는 앱이 ${STORE_PENDING_MAX}개예요. 결과가 나온 뒤에 올려 주세요.`,
      );
    }
    const goesLive = !existing || !LIVE.includes(existing.status);
    const liveOrWaiting = others.filter(
      (m) => LIVE.includes(m.status) || m.status === "pending",
    ).length;
    if (goesLive && liveOrWaiting >= STORE_LIVE_MAX) {
      throw new HttpError(
        429,
        "store_live_max",
        `스토어에는 한 사람이 ${STORE_LIVE_MAX}개까지 올릴 수 있어요. 내 정보 > 스토어에 올린 앱에서 하나를 내린 뒤 올려 주세요.`,
      );
    }

    if (!existing) {
      const [row] = await tx
        .insert(storeItems)
        .values({
          creatorId: userId,
          sourceAppId: appId,
          status: "pending",
          ...meta,
          ...pending,
          createdAt: now,
        })
        .returning({ id: storeItems.id });
      if (!row) throw new Error("store item insert returned nothing");
      return { id: row.id, status: "pending" as const, isNew: true };
    }
    // 게시 중이면 새 버전만 검수에 올리고 지금 버전은 그대로 보입니다.
    // 반려됐거나 내린 항목은 같은 항목으로 다시 신청합니다(가져간 수가 이어짐).
    const status: StoreItemStatus = existing.status === "approved" ? "approved" : "pending";
    await tx
      .update(storeItems)
      .set(status === "pending" ? { status, ...meta, ...pending } : { ...pending })
      .where(eq(storeItems.id, existing.id));
    return { id: existing.id, status, isNew: false };
  });
}

export async function listMyItems(db: Db, userId: string): Promise<MyStoreItem[]> {
  const rows = await db
    .select({ item: storeItems, spaceId: apps.spaceId })
    .from(storeItems)
    .leftJoin(apps, and(eq(apps.id, storeItems.sourceAppId), isNull(apps.deletedAt)))
    .where(and(eq(storeItems.creatorId, userId), ne(storeItems.status, "removed")))
    .orderBy(desc(storeItems.createdAt));
  const uses = rows.length > 0 ? await templateUses(db) : new Map<string, number>();
  return rows.map(({ item, spaceId }) => {
    const m = shownMeta(item);
    return {
      id: item.id,
      status: item.status,
      pending: item.pendingHtml !== null,
      name: m.name,
      emoji: m.emoji,
      category: m.category,
      nick: m.nick,
      appId: spaceId ? item.sourceAppId : null,
      spaceId: spaceId ?? null,
      rejectReason: item.result === "rejected" ? item.resultReason : null,
      uses: uses.get(storeTemplateId(item.id)) ?? 0,
      createdAt: item.createdAt.toISOString(),
      approvedAt: item.approvedAt?.toISOString() ?? null,
    };
  });
}

/** 내리기(만든 사람). 이미 가져간 앱은 그대로 남습니다. 지울 썸네일 키를 돌려줍니다. */
export async function removeMyItem(db: Db, userId: string, id: string, now: Date) {
  if (!isUuid(id)) throw errors.notFound();
  const [row] = await db
    .select({ thumbKey: storeItems.thumbKey })
    .from(storeItems)
    .where(and(eq(storeItems.id, id), eq(storeItems.creatorId, userId)));
  if (!row) throw errors.notFound();
  await db.update(storeItems).set(takenDown(now)).where(eq(storeItems.id, id));
  return { thumbKey: row.thumbKey };
}

const takenDown = (now: Date) => ({
  status: "removed" as const,
  pendingHtml: null,
  pendingSize: null,
  pendingSha256: null,
  pendingMeta: null,
  pendingAt: null,
  thumbKey: null,
  updatedAt: now,
});

/** 탈퇴: 그 사람의 스토어 앱을 모두 내리고 별명을 지웁니다. 지울 썸네일 키를 돌려줍니다. */
export async function takeDownAllOf(tx: DbOrTx, userId: string, now: Date) {
  const rows = await tx
    .select({ thumbKey: storeItems.thumbKey })
    .from(storeItems)
    .where(and(eq(storeItems.creatorId, userId), isNotNull(storeItems.thumbKey)));
  await tx
    .update(storeItems)
    .set({ ...takenDown(now), nick: DELETED_USER_NAME, result: null })
    .where(eq(storeItems.creatorId, userId));
  return rows.flatMap((r) => (r.thumbKey ? [r.thumbKey] : []));
}

/** 홈에서 한 번 보여 줄 검수 결과 */
export async function listResultsUnseen(db: Db, userId: string): Promise<StoreResult[]> {
  const rows = await db
    .select()
    .from(storeItems)
    .where(
      and(
        eq(storeItems.creatorId, userId),
        isNotNull(storeItems.result),
        isNull(storeItems.resultSeenAt),
      ),
    )
    .orderBy(storeItems.resultAt)
    .limit(10);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    emoji: r.emoji,
    outcome: r.result ?? "approved",
    reason: r.resultReason,
  }));
}

export async function markResultSeen(db: Db, userId: string, id: string, now: Date) {
  if (!isUuid(id)) throw errors.notFound();
  const done = await db
    .update(storeItems)
    .set({ resultSeenAt: now })
    .where(
      and(eq(storeItems.id, id), eq(storeItems.creatorId, userId), isNotNull(storeItems.result)),
    )
    .returning({ id: storeItems.id });
  if (done.length === 0) throw errors.notFound();
}

// ── 스토어(로그인 없이) ──

export const thumbPath = (id: string, version: number) => `/v1/store/${id}/thumb?v=${version}`;

function summaryOf(r: ItemRow, apiOrigin: string, uses: number): TemplateSummary {
  return {
    id: storeTemplateId(r.id),
    engine: "html",
    category: r.category,
    name: r.name,
    description: r.description,
    emoji: r.emoji,
    theme: r.theme,
    addedAt: day(r.approvedAt ?? r.createdAt),
    uses,
    creatorNick: r.nick,
    ...(r.thumbKey ? { thumb: `${apiOrigin}${thumbPath(r.id, r.version)}` } : {}),
  };
}

/** 게시 중인 사용자 앱(스토어 목록에 기본 앱과 함께) */
export async function listPublicItems(db: DbOrTx, apiOrigin: string, uses: Map<string, number>) {
  const rows = await db
    .select()
    .from(storeItems)
    .where(eq(storeItems.status, "approved"))
    .orderBy(desc(storeItems.approvedAt))
    .limit(500);
  return rows.map((r) => summaryOf(r, apiOrigin, uses.get(storeTemplateId(r.id)) ?? 0));
}

async function findLive(db: DbOrTx, id: string) {
  if (!isUuid(id)) return null;
  const [r] = await db
    .select()
    .from(storeItems)
    .where(and(eq(storeItems.id, id), eq(storeItems.status, "approved")));
  return r?.html ? r : null;
}

/** 앱 소개(GET /templates/u-…): 템플릿 모양 + 코드 */
export async function getPublicTemplate(db: Db, id: string, apiOrigin: string) {
  const r = await findLive(db, id);
  if (!r?.html) throw errors.notFound();
  const uses = (await templateUses(db)).get(storeTemplateId(r.id)) ?? 0;
  const t: Template = {
    ...summaryOf(r, apiOrigin, uses),
    title: r.name,
    config: { theme: r.theme },
    theme: r.theme,
    html: await gunzipText(r.html),
  };
  return t;
}

/** 가져오기(앱 만들기)용: 게시 중인 코드와 테마. 없거나 내렸으면 null */
export async function loadLiveForImport(db: DbOrTx, id: string) {
  const r = await findLive(db, id);
  if (!r?.html) return null;
  return { html: await gunzipText(r.html), theme: r.theme, name: r.name };
}

/** 썸네일 키(게시 중일 때만) */
export async function liveThumbKey(db: Db, id: string) {
  const r = await findLive(db, id);
  return r?.thumbKey ?? null;
}

export interface StoreReportOutcome {
  recorded: boolean;
  reporters: number;
  hiddenNow: boolean;
  name: string;
}

/**
 * 신고. 운영자가 마지막으로 확인한 뒤 로그인한 서로 다른 신고자가 STORE_REPORT_HIDE 명이면 숨깁니다.
 * 익명 신고는 남기기만 하고 수에 넣지 않습니다(누구나 쉽게 늘릴 수 있어서, 링크 신고와 같은 규칙).
 */
export async function reportItem(
  db: Db,
  id: string,
  reporterUserId: string | null,
  input: ReportInput,
  now: Date,
): Promise<StoreReportOutcome> {
  if (!isUuid(id)) throw errors.notFound();
  return db.transaction(async (tx) => {
    const [item] = await tx
      .select()
      .from(storeItems)
      .where(and(eq(storeItems.id, id), eq(storeItems.status, "approved")))
      .for("update");
    if (!item) throw errors.notFound();
    const since = and(
      eq(storeReports.itemId, id),
      gt(storeReports.createdAt, item.reviewedAt ?? new Date(0)),
    );
    let recorded = true;
    if (reporterUserId) {
      const [dup] = await tx
        .select({ id: storeReports.id })
        .from(storeReports)
        .where(
          and(
            since,
            eq(storeReports.reporterKind, "user"),
            eq(storeReports.reporterId, reporterUserId),
          ),
        )
        .limit(1);
      if (dup) recorded = false;
    }
    if (recorded) {
      await tx.insert(storeReports).values({
        itemId: id,
        reason: input.reason,
        detail: input.detail ? input.detail : null,
        reporterKind: reporterUserId ? "user" : "anon",
        reporterId: reporterUserId,
        createdAt: now,
      });
    }
    const [counted] = await tx
      .select({ n: sql<number>`count(distinct ${storeReports.reporterId})::int` })
      .from(storeReports)
      .where(and(since, eq(storeReports.reporterKind, "user")));
    const reporters = counted?.n ?? 0;
    const hiddenNow = reporters >= STORE_REPORT_HIDE;
    if (hiddenNow) {
      await tx
        .update(storeItems)
        .set({ status: "hidden", updatedAt: now })
        .where(eq(storeItems.id, id));
    }
    return { recorded, reporters, hiddenNow, name: item.name };
  });
}

export function storeReportAlertText(id: string, input: ReportInput, out: StoreReportOutcome) {
  return [
    `🚩 스토어 앱 신고 · ${REPORT_REASON_LABEL[input.reason]} · '${out.name}'`,
    `확인 뒤 신고한 사람 ${out.reporters}명${out.hiddenNow ? " → 스토어에서 숨겼어요" : ""}`,
    `검수함: /admin/store/${id}`,
  ].join("\n");
}

export function submitAlertText(r: { id: string; isNew: boolean }, input: SubmitInput) {
  return [
    `📦 스토어 ${r.isNew ? "새 신청" : "새 버전"} · ${TEMPLATE_CATEGORY_LABEL[input.category]} · ${input.emoji} ${input.name}`,
    `검수함: /admin/store/${r.id}`,
  ].join("\n");
}

// ── 운영자 ──

export function isAdmin(adminUserIds: readonly string[], userId: string) {
  return adminUserIds.includes("*") || adminUserIds.includes(userId.toLowerCase());
}

async function reportCounts(db: DbOrTx, rows: ItemRow[]) {
  if (rows.length === 0) return new Map<string, number>();
  const counts = await db
    .select({ id: storeReports.itemId, n: sql<number>`count(*)::int` })
    .from(storeReports)
    .innerJoin(storeItems, eq(storeItems.id, storeReports.itemId))
    .where(
      and(
        inArray(
          storeReports.itemId,
          rows.map((r) => r.id),
        ),
        sql`${storeReports.createdAt} > coalesce(${storeItems.reviewedAt}, 'epoch'::timestamptz)`,
      ),
    )
    .groupBy(storeReports.itemId);
  return new Map(counts.map((c) => [c.id, c.n]));
}

function adminItemOf(r: ItemRow, reports: number): AdminStoreItem {
  const m = shownMeta(r);
  return {
    id: r.id,
    status: r.status,
    pending: r.pendingHtml !== null,
    name: m.name,
    description: m.description,
    emoji: m.emoji,
    category: m.category,
    nick: m.nick,
    version: r.version,
    reports,
    hasThumb: r.thumbKey !== null,
    submittedAt: (r.pendingAt ?? r.createdAt).toISOString(),
    approvedAt: r.approvedAt?.toISOString() ?? null,
  };
}

export async function adminList(db: Db, filter: AdminStoreFilter): Promise<AdminStoreItem[]> {
  const where = {
    review: isNotNull(storeItems.pendingHtml),
    hidden: eq(storeItems.status, "hidden"),
    live: eq(storeItems.status, "approved"),
    done: or(eq(storeItems.status, "rejected"), eq(storeItems.status, "removed")),
  }[filter];
  const rows = await db
    .select()
    .from(storeItems)
    .where(where)
    .orderBy(filter === "review" ? storeItems.pendingAt : desc(storeItems.updatedAt))
    .limit(100);
  const counts = await reportCounts(db, rows);
  return rows.map((r) => adminItemOf(r, counts.get(r.id) ?? 0));
}

async function findItem(db: DbOrTx, id: string, lock = false) {
  if (!isUuid(id)) throw errors.notFound();
  const q = db.select().from(storeItems).where(eq(storeItems.id, id));
  const [r] = lock ? await q.for("update") : await q;
  if (!r) throw errors.notFound();
  return r;
}

export async function adminDetail(db: Db, id: string): Promise<AdminStoreDetail> {
  const r = await findItem(db, id);
  const counts = await reportCounts(db, [r]);
  const code = r.pendingHtml ?? r.html;
  const reportList = await db
    .select({
      reason: storeReports.reason,
      detail: storeReports.detail,
      createdAt: storeReports.createdAt,
    })
    .from(storeReports)
    .where(eq(storeReports.itemId, id))
    .orderBy(desc(storeReports.createdAt))
    .limit(20);
  return {
    ...adminItemOf(r, counts.get(r.id) ?? 0),
    html: code ? await gunzipText(code) : "",
    live:
      r.html && r.pendingMeta
        ? { name: r.name, description: r.description, emoji: r.emoji, nick: r.nick }
        : null,
    reportList: reportList.map((x) => ({
      reason: REPORT_REASON_LABEL[x.reason as ReportInput["reason"]] ?? x.reason,
      detail: x.detail,
      createdAt: x.createdAt.toISOString(),
    })),
  };
}

const noPending = {
  pendingHtml: null,
  pendingSize: null,
  pendingSha256: null,
  pendingMeta: null,
  pendingAt: null,
};

/** 승인: 검수 중인 버전을 게시합니다. 새 썸네일을 찍을 수 있게 버전과 예전 썸네일 키를 돌려줍니다. */
export async function adminApprove(db: Db, id: string, now: Date) {
  return db.transaction(async (tx) => {
    const r = await findItem(tx, id, true);
    if (!r.pendingHtml || !r.pendingMeta) {
      throw errors.conflict("검수할 버전이 없어요. 새로 불러와 주세요.");
    }
    const version = r.version + 1;
    await tx
      .update(storeItems)
      .set({
        ...r.pendingMeta,
        html: r.pendingHtml,
        size: r.pendingSize,
        sha256: r.pendingSha256,
        version,
        status: "approved",
        approvedAt: r.approvedAt ?? now,
        thumbKey: null,
        ...noPending,
        result: "approved",
        resultReason: null,
        resultAt: now,
        resultSeenAt: null,
        updatedAt: now,
      })
      .where(eq(storeItems.id, id));
    return { version, oldThumbKey: r.thumbKey };
  });
}

/** 반려: 첫 신청이면 반려 상태로, 새 버전이면 지금 버전을 그대로 둡니다. */
export async function adminReject(db: Db, id: string, reason: string, now: Date) {
  return db.transaction(async (tx) => {
    const r = await findItem(tx, id, true);
    if (!r.pendingHtml) throw errors.conflict("검수할 버전이 없어요. 새로 불러와 주세요.");
    await tx
      .update(storeItems)
      .set({
        status: r.status === "pending" ? "rejected" : r.status,
        ...noPending,
        result: "rejected",
        resultReason: reason,
        resultAt: now,
        resultSeenAt: null,
        updatedAt: now,
      })
      .where(eq(storeItems.id, id));
  });
}

/** 숨김을 풀고 다시 게시(신고는 여기까지 확인한 것으로) */
export async function adminRestore(db: Db, id: string, now: Date) {
  const r = await findItem(db, id);
  if (!LIVE.includes(r.status))
    throw errors.conflict("게시 중이거나 숨긴 앱만 다시 보일 수 있어요.");
  await db
    .update(storeItems)
    .set({ status: "approved", reviewedAt: now, updatedAt: now })
    .where(eq(storeItems.id, id));
}

export async function adminHide(db: Db, id: string, now: Date) {
  const r = await findItem(db, id);
  if (r.status !== "approved") throw errors.conflict("게시 중인 앱만 숨길 수 있어요.");
  await db
    .update(storeItems)
    .set({ status: "hidden", updatedAt: now })
    .where(eq(storeItems.id, id));
}

/** 운영자가 내림(사유는 만든 사람에게 홈에서 보여 줌). 지울 썸네일 키를 돌려줍니다. */
export async function adminRemove(db: Db, id: string, reason: string, now: Date) {
  const r = await findItem(db, id);
  await db
    .update(storeItems)
    .set({
      ...takenDown(now),
      result: "removed",
      resultReason: reason,
      resultAt: now,
      resultSeenAt: null,
    })
    .where(eq(storeItems.id, id));
  return { thumbKey: r.thumbKey };
}

/** 찍은 썸네일을 붙입니다. 그사이 새 버전이 승인됐으면(버전이 다르면) 붙이지 않습니다. */
export async function setThumb(db: Db, id: string, version: number, key: string) {
  const done = await db
    .update(storeItems)
    .set({ thumbKey: key })
    .where(and(eq(storeItems.id, id), eq(storeItems.version, version)))
    .returning({ id: storeItems.id });
  return done.length > 0;
}

export async function itemVersion(db: Db, id: string) {
  const r = await findItem(db, id);
  if (r.status !== "approved") throw errors.conflict("게시 중인 앱만 썸네일을 찍을 수 있어요.");
  return { version: r.version, oldThumbKey: r.thumbKey };
}

export const thumbKeyOf = (id: string, version: number) => `store-thumb/${id}/${version}`;
