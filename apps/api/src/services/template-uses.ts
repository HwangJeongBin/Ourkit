import { and, count, isNotNull, isNull } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { apps } from "../db/schema";

/**
 * 템플릿마다 그것으로 만든 앱 수(지운 앱 제외). 스토어의 '많이 쓰는 앱' 정렬에 씁니다(결정 2026-12-14).
 * 누가 만들었는지는 담지 않고 수만 셉니다.
 */
export async function templateUses(db: DbOrTx): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: apps.templateId, n: count() })
    .from(apps)
    .where(and(isNotNull(apps.templateId), isNull(apps.deletedAt)))
    .groupBy(apps.templateId);
  return new Map(rows.flatMap((r) => (r.id ? [[r.id, Number(r.n)] as const] : [])));
}
