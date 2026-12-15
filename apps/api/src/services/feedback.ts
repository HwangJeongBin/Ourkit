import {
  FEEDBACK_DAILY_MAX,
  FEEDBACK_KIND_LABEL,
  FEEDBACK_REPLY_MAX,
  FEEDBACK_RETENTION_DAYS,
  type FeedbackInput,
  type FeedbackKind,
  type FeedbackReply,
  SPACE_KIND_LABEL,
  type SpaceKind,
  findTemplate,
} from "@ourkit/schema";
import { and, count, desc, eq, gte, isNotNull, isNull, lt, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { feedback, users } from "../db/schema";
import { HttpError, errors } from "../lib/http";

const DAY = 24 * 60 * 60 * 1000;
const PRUNE_BATCH = 100;
/** 홈에서 보여 줄 때 보낸 글은 앞부분만 */
const EXCERPT = 60;

export const feedbackLimited = () =>
  new HttpError(429, "rate_limited", "오늘은 더 보낼 수 없어요. 내일 다시 보내 주세요.");

type Input = Omit<FeedbackInput, "text"> & { text: string };

/** 의견을 받습니다. 한 사람 하루 FEEDBACK_DAILY_MAX 개까지. */
export async function createFeedback(
  db: DbOrTx,
  userId: string,
  input: Input,
  now: Date,
): Promise<{ id: string }> {
  const [today] = await db
    .select({ n: count() })
    .from(feedback)
    .where(
      and(eq(feedback.userId, userId), gte(feedback.createdAt, new Date(now.getTime() - DAY))),
    );
  if ((today?.n ?? 0) >= FEEDBACK_DAILY_MAX) throw feedbackLimited();
  if (input.templateId && !findTemplate(input.templateId)) {
    throw errors.badRequest("고쳐 달라고 할 수 있는 템플릿이 아니에요.");
  }

  await pruneFeedback(db, now);
  const [row] = await db
    .insert(feedback)
    .values({
      userId,
      kind: input.kind,
      text: input.text,
      spaceKind: input.spaceKind ?? null,
      from: input.from ?? null,
      templateId: input.templateId ?? null,
      platform: input.platform,
      appVer: input.appVer,
      createdAt: now,
    })
    .returning({ id: feedback.id });
  if (!row) throw new Error("feedback insert returned nothing");
  return { id: row.id };
}

/** 보관 기간이 지난 것을 조금씩 지웁니다. */
export async function pruneFeedback(db: DbOrTx, now: Date) {
  const cutoff = new Date(now.getTime() - FEEDBACK_RETENTION_DAYS * DAY);
  await db
    .delete(feedback)
    .where(
      sql`${feedback.id} in (${db
        .select({ id: feedback.id })
        .from(feedback)
        .where(lt(feedback.createdAt, cutoff))
        .limit(PRUNE_BATCH)})`,
    );
}

const excerpt = (t: string) => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > EXCERPT ? `${one.slice(0, EXCERPT)}…` : one;
};

/** 답이 왔지만 아직 보여 드리지 않은 것(오래된 것부터) */
export async function listRepliesUnseen(db: DbOrTx, userId: string): Promise<FeedbackReply[]> {
  const rows = await db
    .select({
      id: feedback.id,
      kind: feedback.kind,
      text: feedback.text,
      createdAt: feedback.createdAt,
      repliedAt: feedback.repliedAt,
      reply: feedback.reply,
    })
    .from(feedback)
    .where(and(eq(feedback.userId, userId), isNotNull(feedback.repliedAt), isNull(feedback.seenAt)))
    .orderBy(feedback.repliedAt)
    .limit(20);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    text: excerpt(r.text),
    createdAt: r.createdAt.toISOString(),
    repliedAt: (r.repliedAt as Date).toISOString(),
    reply: r.reply ?? "",
  }));
}

/** 답을 봤음. 내 것이 아니거나 답이 없으면 404. */
export async function markReplySeen(db: DbOrTx, userId: string, id: string, now: Date) {
  const done = await db
    .update(feedback)
    .set({ seenAt: now })
    .where(and(eq(feedback.id, id), eq(feedback.userId, userId), isNotNull(feedback.repliedAt)))
    .returning({ id: feedback.id });
  if (done.length === 0) throw errors.notFound();
}

// ── 운영자(mod 명령) ──

/**
 * 목록(새것부터). all 이 아니면 아직 답하지 않은 것만.
 * templateId 를 주면 그 템플릿을 고쳐 달라는 요청만(답했든 아니든), 템플릿별로 모아 보기용.
 */
export async function listFeedback(
  db: DbOrTx,
  opts: { all?: boolean; templateId?: string; limit?: number } = {},
) {
  return db
    .select({
      id: feedback.id,
      createdAt: feedback.createdAt,
      kind: feedback.kind,
      text: feedback.text,
      spaceKind: feedback.spaceKind,
      from: feedback.from,
      templateId: feedback.templateId,
      platform: feedback.platform,
      repliedAt: feedback.repliedAt,
      reply: feedback.reply,
      seenAt: feedback.seenAt,
      userName: users.displayName,
    })
    .from(feedback)
    .innerJoin(users, eq(users.id, feedback.userId))
    .where(
      opts.templateId
        ? eq(feedback.templateId, opts.templateId)
        : opts.all
          ? undefined
          : isNull(feedback.repliedAt),
    )
    .orderBy(desc(feedback.createdAt))
    .limit(opts.limit ?? 50);
}

/** 템플릿별로 고쳐 달라는 요청 수(많은 것부터). open 은 아직 답하지 않은 수 */
export async function countFixByTemplate(db: DbOrTx) {
  return db
    .select({
      templateId: feedback.templateId,
      n: count(),
      open: sql<number>`count(*) filter (where ${feedback.repliedAt} is null)`.mapWith(Number),
    })
    .from(feedback)
    .where(isNotNull(feedback.templateId))
    .groupBy(feedback.templateId)
    .orderBy(desc(count()));
}

/** 답하기. 다음 방문 때 보낸 사람에게 보여 줍니다. 다시 답하면 고쳐 쓰고 다시 보여 줍니다. */
export async function replyFeedback(db: DbOrTx, id: string, reply: string, now: Date) {
  const text = reply.trim().slice(0, FEEDBACK_REPLY_MAX);
  if (!text) return false;
  const done = await db
    .update(feedback)
    .set({ reply: text, repliedAt: now, seenAt: null })
    .where(eq(feedback.id, id))
    .returning({ id: feedback.id });
  return done.length > 0;
}

/** 운영자 알림(디스코드)에 보낼 글. 사용자가 운영자에게 보낸 글이라 앞 300자를 싣고, 이름은 싣지 않습니다. */
export function feedbackAlertText(input: {
  id: string;
  kind: FeedbackKind;
  text: string;
  spaceKind?: SpaceKind;
  from?: string;
  templateId?: string;
  platform: string;
}) {
  const tpl = input.templateId ? findTemplate(input.templateId) : undefined;
  const where = [
    tpl && `${tpl.emoji} ${tpl.name}(${tpl.id})`,
    input.spaceKind && `${SPACE_KIND_LABEL[input.spaceKind]} 공간`,
    input.from && `${input.from} 화면`,
    input.platform,
  ].filter(Boolean);
  const body = input.text.length > 300 ? `${input.text.slice(0, 300)}…` : input.text;
  return [
    `💬 ${FEEDBACK_KIND_LABEL[input.kind]} · ${where.join(" · ")}`,
    body,
    `답하기: pnpm --filter @ourkit/api run mod -- reply ${input.id} <답>`,
  ].join("\n");
}
