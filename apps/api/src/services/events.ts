import {
  EVENT_MAX_AGO_MS,
  EVENT_PROPS_MAX_BYTES,
  EVENT_RETENTION_DAYS,
  EventBatch,
  EventEnvelope,
  TrackedEvent,
  errorSig,
} from "@ourkit/schema";
import { lt, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { events } from "../db/schema";
import { errors } from "../lib/http";

/** 한 번 넣을 때 함께 지우는 오래된 기록 수(예약 작업 없이 조금씩) */
const PRUNE_BATCH = 500;

/** 속성 가운데 오류 서명은 서버에서 한 번 더 정리합니다(화면이 빠뜨려도 글이 남지 않게). */
const SIG_KEYS = new Set(["sig", "last_error_sig"]);

function cleanProps(props: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(props)) {
    out[k] = SIG_KEYS.has(k) && typeof v === "string" ? errorSig(v) : v;
  }
  return out;
}

/**
 * 사용 기록을 받습니다. 묶음 자체가 틀리면 400, 기록 하나가 목록에 없거나 1KB 를 넘으면 그것만 버립니다
 * (화면 버전이 달라도 나머지는 받으려고). 시각은 서버 시계에서 ago 를 빼서 정합니다.
 */
export async function recordEvents(
  db: DbOrTx,
  input: { body: unknown; userId: string | null; now: Date },
): Promise<{ accepted: number; dropped: number }> {
  const batch = EventBatch.safeParse(input.body);
  if (!batch.success) throw errors.badRequest("기록 묶음 형식이 맞지 않습니다.");
  const { visitId, platform, appVer } = batch.data;

  const rows: (typeof events.$inferInsert)[] = [];
  for (const raw of batch.data.events) {
    const env = EventEnvelope.safeParse(raw);
    if (!env.success) continue;
    const ev = TrackedEvent.safeParse({ name: env.data.name, props: env.data.props });
    if (!ev.success) continue;
    const props = cleanProps(ev.data.props);
    if (new TextEncoder().encode(JSON.stringify(props)).length > EVENT_PROPS_MAX_BYTES) continue;
    const ago = Math.min(env.data.ago, EVENT_MAX_AGO_MS);
    rows.push({
      at: new Date(input.now.getTime() - ago),
      name: ev.data.name,
      props,
      userId: input.userId,
      visitId,
      platform,
      appVer,
      spaceKind: env.data.spaceKind ?? null,
      template: env.data.template ?? null,
    });
  }

  await pruneEvents(db, input.now);
  if (rows.length > 0) await db.insert(events).values(rows);
  return { accepted: rows.length, dropped: batch.data.events.length - rows.length };
}

/** 보관 기간이 지난 기록을 조금씩 지웁니다. */
export async function pruneEvents(db: DbOrTx, now: Date) {
  const cutoff = new Date(now.getTime() - EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  await db
    .delete(events)
    .where(
      sql`${events.id} in (${db
        .select({ id: events.id })
        .from(events)
        .where(lt(events.at, cutoff))
        .limit(PRUNE_BATCH)})`,
    );
}
