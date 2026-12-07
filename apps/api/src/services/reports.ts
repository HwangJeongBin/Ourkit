import { REPORT_BLOCK_THRESHOLD, REPORT_REASON_LABEL, type ReportInput } from "@ourkit/schema";
import { and, desc, eq, gt, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { appLinks, appReports, apps } from "../db/schema";
import type { ParticipantRow } from "./app-access";

export type Reporter =
  | { kind: "participant"; id: string }
  | { kind: "user"; id: string }
  | { kind: "anon"; id: null };

/** 참여자 > 로그인 사용자 > 익명 순으로 신고한 사람을 정합니다. */
export function reporterOf(participant: ParticipantRow | null, userId: string | null): Reporter {
  if (participant) return { kind: "participant", id: participant.id };
  if (userId) return { kind: "user", id: userId };
  return { kind: "anon", id: null };
}

export interface ReportOutcome {
  /** 새로 남겼으면 true. 같은 사람이 이미 신고했으면 false(한 번으로 셈) */
  recorded: boolean;
  /** 운영자 확인 뒤로 모인 서로 다른 신고자 수(익명 제외) */
  reporters: number;
  /** 이번 신고로 링크를 닫았으면 true */
  blockedNow: boolean;
}

/**
 * 공개 링크 신고를 남기고, 운영자가 마지막으로 확인한 뒤 서로 다른 신고자가
 * REPORT_BLOCK_THRESHOLD 명 이상이면 링크를 닫습니다. 공간 안의 앱·기록은 건드리지 않습니다.
 * 익명 신고는 남기지만 닫기 수에는 넣지 않습니다(누구나 쉽게 늘릴 수 있어서).
 */
export async function recordReport(
  db: Db,
  link: { appId: string; reviewedAt: Date | null },
  reporter: Reporter,
  input: ReportInput,
  now: Date,
): Promise<ReportOutcome> {
  return db.transaction(async (tx) => {
    // 같은 앱 신고를 차례로 처리해 문턱을 두 번 넘거나 놓치지 않게 합니다.
    await tx
      .select({ id: appLinks.appId })
      .from(appLinks)
      .where(eq(appLinks.appId, link.appId))
      .for("update");
    const since = link.reviewedAt ?? new Date(0);
    const sinceReview = and(eq(appReports.appId, link.appId), gt(appReports.createdAt, since));

    let recorded = true;
    if (reporter.id !== null) {
      const [dup] = await tx
        .select({ id: appReports.id })
        .from(appReports)
        .where(
          and(
            sinceReview,
            eq(appReports.reporterKind, reporter.kind),
            eq(appReports.reporterId, reporter.id),
          ),
        )
        .limit(1);
      if (dup) recorded = false;
    }
    if (recorded) {
      await tx.insert(appReports).values({
        appId: link.appId,
        reason: input.reason,
        detail: input.detail ? input.detail : null,
        reporterKind: reporter.kind,
        reporterId: reporter.id,
        createdAt: now,
      });
    }

    const [counted] = await tx
      .select({
        n: sql<number>`count(distinct (${appReports.reporterKind} || ':' || ${appReports.reporterId}))::int`,
      })
      .from(appReports)
      .where(and(sinceReview, isNotNull(appReports.reporterId)));
    const reporters = counted?.n ?? 0;

    let blockedNow = false;
    if (reporters >= REPORT_BLOCK_THRESHOLD) {
      const closed = await tx
        .update(appLinks)
        .set({ blockedAt: now })
        .where(and(eq(appLinks.appId, link.appId), isNull(appLinks.blockedAt)))
        .returning({ appId: appLinks.appId });
      blockedNow = closed.length > 0;
    }
    return { recorded, reporters, blockedNow };
  });
}

/** 운영자 알림 문구. 신고 내용은 사용자가 쓴 글이라 그대로 붙이되 길이는 알림 쪽에서 자릅니다. */
export function reportAlertText(
  app: { id: string; title: string },
  input: ReportInput,
  out: ReportOutcome,
): string {
  const lines = [
    "🚩 공개 링크 신고",
    `앱: ${app.title}`,
    `사유: ${REPORT_REASON_LABEL[input.reason]}`,
    input.detail ? `설명: ${input.detail}` : null,
    `신고한 사람: ${out.reporters}/${REPORT_BLOCK_THRESHOLD}명`,
    out.blockedNow ? "➡️ 링크를 자동으로 닫았어요. 확인 뒤 `mod unblock` 으로 열 수 있어요." : null,
    `app id: ${app.id}`,
  ];
  return lines.filter((l) => l !== null).join("\n");
}

// ── 운영자 명령(pnpm --filter @ourkit/api run mod) ───────────────

/** 운영자가 링크를 바로 닫음. 링크를 만든 적이 없으면 false */
export async function blockLink(db: Db, appId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(appLinks)
    .set({ blockedAt: now })
    .where(eq(appLinks.appId, appId))
    .returning({ appId: appLinks.appId });
  return rows.length > 0;
}

/** 운영자가 확인하고 다시 엶. 지금까지의 신고는 확인한 것으로 보고 새 신고부터 다시 셉니다. */
export async function unblockLink(db: Db, appId: string, now: Date): Promise<boolean> {
  const rows = await db
    .update(appLinks)
    .set({ blockedAt: null, reviewedAt: now })
    .where(eq(appLinks.appId, appId))
    .returning({ appId: appLinks.appId });
  return rows.length > 0;
}

/** 최근 신고 목록(운영자 확인용) */
export async function listReports(db: Db, opts: { appId?: string; limit?: number } = {}) {
  return db
    .select({
      appId: appReports.appId,
      title: apps.title,
      reason: appReports.reason,
      detail: appReports.detail,
      reporterKind: appReports.reporterKind,
      createdAt: appReports.createdAt,
      blockedAt: appLinks.blockedAt,
      reviewedAt: appLinks.reviewedAt,
    })
    .from(appReports)
    .innerJoin(apps, eq(apps.id, appReports.appId))
    .leftJoin(appLinks, eq(appLinks.appId, appReports.appId))
    .where(opts.appId ? eq(appReports.appId, opts.appId) : undefined)
    .orderBy(desc(appReports.createdAt))
    .limit(opts.limit ?? 30);
}
