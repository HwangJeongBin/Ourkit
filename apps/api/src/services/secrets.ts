import {
  HtmlSecrets,
  type LockedResult,
  type SecretCheckResult,
  normalizeAnswer,
  secretOpenAt,
} from "@ourkit/schema";
import { and, eq } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { appKv } from "../db/schema";
import { errors } from "../lib/http";
import type { AppAccess } from "./app-access";
import { requireHtml } from "./records";

/**
 * HTML 앱 비밀(2-4, 설계 4장 ⑦⑧). 정답·잠긴 내용은 apps.private_config 에만 있고,
 * HTML·실행 표·앱 정보 응답에는 나가지 않습니다. 여기서도 정답 자체는 돌려주지 않고
 * 맞았는지만, 잠긴 내용은 조건이 맞을 때만 돌려줍니다.
 * 시도 횟수 제한(사람·키마다 분당 10회)은 라우트에서 겁니다.
 */

function secretsOf(a: AppAccess): HtmlSecrets {
  requireHtml(a);
  const r = HtmlSecrets.safeParse(a.app.privateConfig ?? {});
  return r.success ? r.data : { answers: {}, locked: {} };
}

/** 빈도 제한·맞힌 기록에 쓰는 사람 구분 */
export function principalKey(a: AppAccess): string {
  return a.principal.kind === "member"
    ? `u:${a.principal.userId}`
    : `p:${a.principal.participantId}`;
}

function solvedOwner(a: AppAccess) {
  return a.principal.kind === "member"
    ? { ownerKind: "solved_user" as const, ownerId: a.principal.userId }
    : { ownerKind: "solved_participant" as const, ownerId: a.principal.participantId };
}

/** 정답 확인. 공백·대소문자를 무시하고 여러 정답 중 하나면 맞음. 맞히면 기록해 잠긴 내용 조건에 씁니다. */
export async function checkSecret(
  db: DbOrTx,
  a: AppAccess,
  key: string,
  answer: string,
  now: Date,
): Promise<SecretCheckResult> {
  const all = secretsOf(a).answers;
  const answers = Object.hasOwn(all, key) ? all[key] : undefined;
  if (!answers) throw errors.notFound();
  const given = normalizeAnswer(answer);
  const correct = given.length > 0 && answers.some((x) => normalizeAnswer(x) === given);
  if (correct) {
    const o = solvedOwner(a);
    await db
      .insert(appKv)
      .values({ appId: a.appId, spaceId: a.spaceId, ...o, key, value: true, updatedAt: now })
      .onConflictDoNothing({ target: [appKv.appId, appKv.ownerKind, appKv.ownerId, appKv.key] });
  }
  return { correct };
}

async function hasSolved(db: DbOrTx, a: AppAccess, key: string) {
  const o = solvedOwner(a);
  const [row] = await db
    .select({ key: appKv.key })
    .from(appKv)
    .where(
      and(
        eq(appKv.appId, a.appId),
        eq(appKv.spaceId, a.spaceId),
        eq(appKv.ownerKind, o.ownerKind),
        eq(appKv.ownerId, o.ownerId),
        eq(appKv.key, key),
      ),
    )
    .limit(1);
  return !!row;
}

/** 잠긴 내용: openAt 이 지났거나, or 에 적은 정답을 이 사람이 맞혔으면 엽니다. 조건이 없으면 열리지 않습니다. */
export async function openLocked(
  db: DbOrTx,
  a: AppAccess,
  key: string,
  now: Date,
): Promise<LockedResult> {
  const locked = secretsOf(a).locked;
  const item = Object.hasOwn(locked, key) ? locked[key] : undefined;
  if (!item) throw errors.notFound();
  const at = item.openAt ? secretOpenAt(item.openAt) : null;
  if (at && now.getTime() >= at.getTime()) return { open: true, content: item.content };
  if (item.or && (await hasSolved(db, a, item.or))) return { open: true, content: item.content };
  return { open: false, until: at ? at.toISOString() : null, needs: item.or ?? null };
}
