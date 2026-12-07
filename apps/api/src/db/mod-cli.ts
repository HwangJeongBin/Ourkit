/**
 * 운영자 명령: 신고 보기, 공개 링크 닫기·다시 열기. DB 에 바로 붙습니다.
 *   PowerShell:  $env:DATABASE_URL="<Neon 직접 연결 URL>"; pnpm --filter @ourkit/api run mod -- reports
 *   pnpm --filter @ourkit/api run mod -- reports [appId]
 *   pnpm --filter @ourkit/api run mod -- block <appId>
 *   pnpm --filter @ourkit/api run mod -- unblock <appId>
 * 닫으면 새 참여·보기가 바로 막히고, 이미 열린 실시간 연결은 권한 재확인(최대 10분) 때 끊깁니다.
 */
import { isUuid } from "../lib/tokens";
import { blockLink, listReports, unblockLink } from "../services/reports";
import { createDb } from "./client";

const USAGE = "사용법: mod reports [appId] | mod block <appId> | mod unblock <appId>";
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 이 없습니다.");
  process.exit(1);
}
const [cmd, arg] = process.argv.slice(2).filter((a) => a !== "--");
if (arg !== undefined && !isUuid(arg)) {
  console.error("appId 는 UUID 여야 합니다.");
  process.exit(1);
}

const { db, close } = createDb(url, { max: 1 });
const t = (d: Date | null) => (d ? d.toISOString().replace("T", " ").slice(0, 16) : "-");
try {
  if (cmd === "reports") {
    const rows = await listReports(db, { appId: arg });
    if (rows.length === 0) console.log("신고가 없습니다.");
    for (const r of rows) {
      const state = r.blockedAt ? `닫힘 ${t(r.blockedAt)}` : "열림";
      console.log(
        `${t(r.createdAt)}  ${r.appId}  [${state}]  ${r.title}  · ${r.reason} · ${r.reporterKind}`,
      );
      if (r.detail) console.log(`    ${r.detail.replace(/\s+/g, " ")}`);
    }
  } else if ((cmd === "block" || cmd === "unblock") && arg) {
    const ok = await (cmd === "block" ? blockLink : unblockLink)(db, arg, new Date());
    console.log(
      ok
        ? cmd === "block"
          ? "링크를 닫았습니다."
          : "링크를 다시 열었습니다(지금까지 신고는 확인한 것으로 봄)."
        : "이 앱은 링크를 만든 적이 없습니다.",
    );
  } else {
    console.error(USAGE);
    process.exitCode = 1;
  }
} finally {
  await close();
}
