/**
 * 운영자 명령: 장애 감지 기록 보기(docs/incident-pipeline-design.md 6·10장). 읽기만 합니다.
 * 1단계는 알림 없이 판정만 남기므로(그림자 운영), 이걸로 오탐·놓친 장애를 살펴 규칙 값을 고칩니다.
 *   PowerShell:  $env:DATABASE_URL="<Neon 직접 연결 URL>"; pnpm --filter @ourkit/api run incidents -- 14
 */
import { desc, gte } from "drizzle-orm";
import { createDb } from "./client";
import { deploys, errorGroups, incidents } from "./schema";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 이 없습니다.");
  process.exit(1);
}
const [daysArg] = process.argv.slice(2).filter((a) => a !== "--");
const days = daysArg === undefined ? 14 : Number(daysArg);
if (!Number.isInteger(days) || days < 1 || days > 180) {
  console.error("사용법: incidents [일수(1~180), 기본 14]");
  process.exit(1);
}

const kst = (d: Date | null) =>
  d ? new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(5, 16).replace("T", " ") : "-";

const { db, close } = createDb(url, { max: 1 });
try {
  const since = new Date(Date.now() - days * 86_400_000);
  const inc = await db
    .select()
    .from(incidents)
    .where(gte(incidents.firstAt, since))
    .orderBy(desc(incidents.firstAt));
  console.log(`\n=== 장애 (최근 ${days}일, ${inc.length}건, 시각은 한국 시각) ===\n`);
  for (const i of inc) {
    const reopened = i.reopened > 0 ? ` 다시 열림 ${i.reopened}` : "";
    console.log(
      `#${i.id} [${i.severity}] ${i.status} ${kst(i.firstAt)} ~ ${kst(i.resolvedAt ?? i.lastAt)} 판정 ${i.hits}번${reopened}\n    ${i.title}`,
    );
  }

  const groups = await db
    .select()
    .from(errorGroups)
    .where(gte(errorGroups.lastSeenAt, since))
    .orderBy(desc(errorGroups.count))
    .limit(20);
  console.log(`\n=== 오류 묶음 (최근 ${days}일 동안 난 것, 많은 순 20개) ===\n`);
  for (const g of groups) {
    console.log(
      `${String(g.count).padStart(5)}건 ${g.fingerprint} ${g.where} ${g.route ?? "-"} ${g.name}: ${g.message}\n       ${kst(g.firstSeenAt)} ${g.firstRelease} → ${kst(g.lastSeenAt)} ${g.lastRelease}${g.frame ? ` @${g.frame}` : ""}`,
    );
  }

  const ds = await db
    .select()
    .from(deploys)
    .where(gte(deploys.firstSeenAt, since))
    .orderBy(desc(deploys.firstSeenAt));
  console.log(`\n=== 배포 (처음 요청을 받은 때) ===\n`);
  for (const d of ds) console.log(`${kst(d.firstSeenAt)} ${d.sha} ${d.versionId}`);
} finally {
  await close();
}
