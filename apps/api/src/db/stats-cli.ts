/**
 * 운영자 명령: 사용 기록 보기(설계 docs/usage-logging-design.md 4장). DB 에 바로 붙어 읽기만 합니다.
 *   PowerShell:  $env:DATABASE_URL="<Neon 직접 연결 URL>"; pnpm --filter @ourkit/api run stats -- funnel
 *   pnpm --filter @ourkit/api run stats -- <funnel|make|errors|templates|screens|links|all> [일수, 기본 30]
 */
import { STATS_KINDS, type StatsKind, formatSections, readStats } from "../services/stats";
import { createDb } from "./client";

const USAGE = `사용법: stats <${[...STATS_KINDS, "all"].join("|")}> [일수(1~90), 기본 30]`;
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 이 없습니다.");
  process.exit(1);
}
const [cmd, daysArg] = process.argv.slice(2).filter((a) => a !== "--");
const days = daysArg === undefined ? 30 : Number(daysArg);
const kinds: StatsKind[] | null =
  cmd === "all"
    ? [...STATS_KINDS]
    : STATS_KINDS.includes(cmd as StatsKind)
      ? [cmd as StatsKind]
      : null;
if (!kinds || !Number.isInteger(days) || days < 1 || days > 90) {
  console.error(USAGE);
  process.exit(1);
}

const { db, close } = createDb(url, { max: 1 });
try {
  const now = new Date();
  for (const k of kinds) {
    console.log(`\n=== ${k} (최근 ${days}일) ===\n`);
    console.log(formatSections(await readStats(db, k, { now, days })));
  }
} finally {
  await close();
}
