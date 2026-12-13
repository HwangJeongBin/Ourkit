import {
  ERROR_REPORT_COMMENT_MAX,
  ERROR_REPORT_DAILY_MAX,
  ERROR_REPORT_NOTE_MAX,
  ERROR_REPORT_RETENTION_DAYS,
  type ErrorReportCategory,
  type ErrorReportInput,
  type FixedErrorReport,
  HTML_MAX_BYTES,
  utf8Bytes,
} from "@ourkit/schema";
import { and, count, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { apps, errorReports, spaces, users } from "../db/schema";
import { HttpError, errors } from "../lib/http";
import { requireMembership } from "./spaces";

const DAY = 24 * 60 * 60 * 1000;
/** 한 번 받을 때 함께 지우는 오래된 것 수 */
const PRUNE_BATCH = 100;

export const errorReportLimited = () =>
  new HttpError(429, "rate_limited", "오늘은 더 보낼 수 없어요. 내일 다시 보내 주세요.");

/**
 * 오류 알리기를 받습니다. 그 공간 멤버만(아니면 404). 앱 id 는 같은 공간의 앱일 때만 남깁니다.
 * 한 사람 하루 ERROR_REPORT_DAILY_MAX 개까지.
 */
export async function createErrorReport(
  db: DbOrTx,
  userId: string,
  input: ErrorReportInput & { issues: string[]; errors: { kind: string; message: string }[] },
  now: Date,
): Promise<{ id: string }> {
  if (input.html && utf8Bytes(input.html) > HTML_MAX_BYTES)
    throw errors.tooLarge("코드가 너무 커요.");
  const { space } = await requireMembership(db, input.spaceId, userId);

  const [today] = await db
    .select({ n: count() })
    .from(errorReports)
    .where(
      and(
        eq(errorReports.userId, userId),
        gte(errorReports.createdAt, new Date(now.getTime() - DAY)),
      ),
    );
  if ((today?.n ?? 0) >= ERROR_REPORT_DAILY_MAX) throw errorReportLimited();

  let appId: string | null = null;
  if (input.appId) {
    const [app] = await db
      .select({ id: apps.id })
      .from(apps)
      .where(and(eq(apps.id, input.appId), eq(apps.spaceId, space.id)));
    appId = app?.id ?? null;
  }

  await pruneErrorReports(db, now);
  const [row] = await db
    .insert(errorReports)
    .values({
      userId,
      spaceId: space.id,
      appId,
      where: input.where,
      category: input.category ?? null,
      step: input.step ?? null,
      issues: input.issues,
      errors: input.errors,
      uploadCode: input.uploadCode ?? null,
      idea: input.idea?.trim() || null,
      html: input.html ?? null,
      platform: input.platform,
      appVer: input.appVer,
      createdAt: now,
    })
    .returning({ id: errorReports.id });
  if (!row) throw new Error("error report insert returned nothing");
  return { id: row.id };
}

/** 보낸 뒤 한 줄 덧붙이기. 내 것만(아니면 404), 다시 보내면 바꿉니다. */
export async function addComment(db: DbOrTx, userId: string, id: string, text: string) {
  const done = await db
    .update(errorReports)
    .set({ comment: text.trim().slice(0, ERROR_REPORT_COMMENT_MAX) })
    .where(and(eq(errorReports.id, id), eq(errorReports.userId, userId)))
    .returning({ id: errorReports.id });
  if (done.length === 0) throw errors.notFound();
}

/** 보관 기간이 지난 것을 조금씩 지웁니다. */
export async function pruneErrorReports(db: DbOrTx, now: Date) {
  const cutoff = new Date(now.getTime() - ERROR_REPORT_RETENTION_DAYS * DAY);
  await db
    .delete(errorReports)
    .where(
      sql`${errorReports.id} in (${db
        .select({ id: errorReports.id })
        .from(errorReports)
        .where(lt(errorReports.createdAt, cutoff))
        .limit(PRUNE_BATCH)})`,
    );
}

/** 고쳤지만 아직 알려 드리지 않은 것(오래된 것부터) */
export async function listFixedUnseen(db: DbOrTx, userId: string): Promise<FixedErrorReport[]> {
  const rows = await db
    .select({
      id: errorReports.id,
      where: errorReports.where,
      createdAt: errorReports.createdAt,
      fixedAt: errorReports.fixedAt,
      note: errorReports.fixNote,
    })
    .from(errorReports)
    .where(
      and(
        eq(errorReports.userId, userId),
        isNotNull(errorReports.fixedAt),
        isNull(errorReports.seenAt),
      ),
    )
    .orderBy(errorReports.fixedAt)
    .limit(20);
  return rows.map((r) => ({
    id: r.id,
    where: r.where,
    createdAt: r.createdAt.toISOString(),
    fixedAt: (r.fixedAt as Date).toISOString(),
    note: r.note,
  }));
}

/** "고쳤어요"를 봤음. 내 것이 아니거나 없으면 404. */
export async function markSeen(db: DbOrTx, userId: string, id: string, now: Date) {
  const done = await db
    .update(errorReports)
    .set({ seenAt: now })
    .where(
      and(
        eq(errorReports.id, id),
        eq(errorReports.userId, userId),
        isNotNull(errorReports.fixedAt),
      ),
    )
    .returning({ id: errorReports.id });
  if (done.length === 0) throw errors.notFound();
}

// ── 운영자(mod 명령) ──

export interface ErrorReportSummary {
  id: string;
  createdAt: Date;
  fixedAt: Date | null;
  where: string;
  category: ErrorReportCategory | null;
  step: string | null;
  comment: string | null;
  issues: string[];
  errors: { kind: string; message: string }[];
  uploadCode: string | null;
  userName: string;
  spaceName: string | null;
  htmlBytes: number;
}

/** 목록(새것부터). all 이 아니면 아직 고치지 않은 것만 */
export async function listErrorReports(
  db: DbOrTx,
  opts: { all?: boolean; limit?: number } = {},
): Promise<ErrorReportSummary[]> {
  const rows = await db
    .select({
      id: errorReports.id,
      createdAt: errorReports.createdAt,
      fixedAt: errorReports.fixedAt,
      where: errorReports.where,
      category: errorReports.category,
      step: errorReports.step,
      comment: errorReports.comment,
      issues: errorReports.issues,
      errors: errorReports.errors,
      uploadCode: errorReports.uploadCode,
      userName: users.displayName,
      spaceName: spaces.name,
      htmlBytes: sql<number>`coalesce(octet_length(${errorReports.html}), 0)`.mapWith(Number),
    })
    .from(errorReports)
    .innerJoin(users, eq(users.id, errorReports.userId))
    .leftJoin(spaces, eq(spaces.id, errorReports.spaceId))
    .where(opts.all ? undefined : isNull(errorReports.fixedAt))
    .orderBy(desc(errorReports.createdAt))
    .limit(opts.limit ?? 50);
  return rows;
}

/** 하나 자세히(코드 포함) */
export async function getErrorReport(db: DbOrTx, id: string) {
  const [row] = await db.select().from(errorReports).where(eq(errorReports.id, id));
  return row ?? null;
}

/** 고쳤다고 표시. 다음 방문 때 보낸 사람에게 알려 드립니다. 이미 고친 것은 한마디만 바꿉니다. */
export async function markFixed(db: DbOrTx, id: string, note: string | null, now: Date) {
  const text = note?.trim().slice(0, ERROR_REPORT_NOTE_MAX) || null;
  const done = await db
    .update(errorReports)
    .set({
      fixedAt: sql`coalesce(${errorReports.fixedAt}, ${now.toISOString()}::timestamptz)`,
      fixNote: text,
    })
    .where(eq(errorReports.id, id))
    .returning({ id: errorReports.id });
  return done.length > 0;
}

/** ask 에서 고른 종류(운영자가 읽는 말) */
export const CATEGORY_LABEL: Record<ErrorReportCategory, string> = {
  request: "원하는 대로 안 만들어짐(생성 품질)",
  run: "만든 앱이 제대로 안 돌아감(실행 품질)",
  flow: "어떻게 하는지 모름·못 넘어감(사용성)",
  other: "그 밖",
};

/** 운영자 알림(디스코드)에 보낼 짧은 글. 코드는 싣지 않습니다. */
export function errorReportAlertText(input: {
  id: string;
  where: string;
  category?: ErrorReportCategory | null;
  step?: string | null;
  issues: string[];
  errors: { kind: string; message: string }[];
  uploadCode?: string | null;
  htmlBytes: number;
}) {
  const code = input.htmlBytes ? `코드 ${Math.round(input.htmlBytes / 1024)}KB` : "코드 없음";
  const parts = [`🛠️ 오류 알림(${input.where}${input.step ? `·${input.step}` : ""}) · ${code}`];
  if (input.category) parts.push(`종류: ${CATEGORY_LABEL[input.category]}`);
  if (input.issues.length) parts.push(`검사: ${input.issues.join(", ")}`);
  if (input.uploadCode) parts.push(`올리기 실패: ${input.uploadCode}`);
  for (const e of input.errors.slice(0, 3)) parts.push(`· [${e.kind}] ${e.message.slice(0, 200)}`);
  parts.push(`보기: pnpm --filter @ourkit/api run mod -- error ${input.id}`);
  return parts.join("\n");
}
