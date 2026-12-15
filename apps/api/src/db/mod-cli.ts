/**
 * 운영자 명령: 신고 보기, 공개 링크 닫기·다시 열기. DB 에 바로 붙습니다.
 *   PowerShell:  $env:DATABASE_URL="<Neon 직접 연결 URL>"; pnpm --filter @ourkit/api run mod -- reports
 *   pnpm --filter @ourkit/api run mod -- reports [appId]
 *   pnpm --filter @ourkit/api run mod -- block <appId>
 *   pnpm --filter @ourkit/api run mod -- unblock <appId>
 * 오류 알리기(사용자가 보낸 오류와 코드):
 *   pnpm --filter @ourkit/api run mod -- errors [all]      아직 고치지 않은 것(all: 전부)
 *   pnpm --filter @ourkit/api run mod -- error <id>        자세히 보기, 코드는 error-<id 앞 8자>.html 로 저장
 *   pnpm --filter @ourkit/api run mod -- fixed <id> [한마디] 고쳤다고 표시(다음 방문 때 보낸 사람에게 알림)
 * 의견·템플릿 요청:
 *   pnpm --filter @ourkit/api run mod -- feedback [all]    아직 답하지 않은 것(all: 전부)
 *   pnpm --filter @ourkit/api run mod -- feedback tpl [templateId]  템플릿별 '고쳐 주세요' 수(id: 그 템플릿 요청 전부)
 *   pnpm --filter @ourkit/api run mod -- reply <id> <답>    답하기(다음 방문 때 보낸 사람 홈에 보임)
 * 스토어 검수(보통은 웹 검수함 /admin/store 에서. 여기서 승인하면 썸네일은 검수함의 '다시 찍기'로):
 *   pnpm --filter @ourkit/api run mod -- store [review|hidden|live|done]  목록(기본 review: 검수 대기)
 *   pnpm --filter @ourkit/api run mod -- store-approve <id>
 *   pnpm --filter @ourkit/api run mod -- store-reject <id> <사유>      사유는 만든 사람 홈에 보임
 * 닫으면 새 참여·보기가 바로 막히고, 이미 열린 실시간 연결은 권한 재확인(최대 10분) 때 끊깁니다.
 */
import { writeFileSync } from "node:fs";
import { AdminStoreFilter, TEMPLATE_CATEGORY_LABEL, findTemplate } from "@ourkit/schema";
import { isUuid } from "../lib/tokens";
import {
  CATEGORY_LABEL,
  getErrorReport,
  listErrorReports,
  markFixed,
} from "../services/error-reports";
import { countFixByTemplate, listFeedback, replyFeedback } from "../services/feedback";
import { blockLink, listReports, unblockLink } from "../services/reports";
import { adminApprove, adminList, adminReject } from "../services/store";
import { createDb } from "./client";

const USAGE =
  "사용법: mod reports [appId] | mod block <appId> | mod unblock <appId> | mod errors [all] | mod error <id> | mod fixed <id> [한마디] | mod feedback [all] | mod feedback tpl [templateId] | mod reply <id> <답> | mod store [review|hidden|live|done] | mod store-approve <id> | mod store-reject <id> <사유>";
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL 이 없습니다.");
  process.exit(1);
}
const [cmd, arg, ...rest] = process.argv.slice(2).filter((a) => a !== "--");
if (
  arg !== undefined &&
  !((cmd === "errors" || cmd === "feedback") && arg === "all") &&
  !(cmd === "feedback" && arg === "tpl") &&
  !(cmd === "store" && AdminStoreFilter.safeParse(arg).success) &&
  !isUuid(arg)
) {
  console.error("id 는 UUID 여야 합니다.");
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
  } else if (cmd === "errors") {
    const rows = await listErrorReports(db, { all: arg === "all" });
    if (rows.length === 0)
      console.log(arg === "all" ? "오류 알림이 없습니다." : "고칠 오류 알림이 없습니다.");
    for (const r of rows) {
      const state = r.fixedAt ? `고침 ${t(r.fixedAt)}` : "새것";
      const what = [
        r.category ? `종류 ${CATEGORY_LABEL[r.category]}` : "",
        r.step ? `단계 ${r.step}` : "",
        r.comment ? `한 줄 "${r.comment.replace(/\s+/g, " ").slice(0, 80)}"` : "",
        r.issues.length ? `검사 ${r.issues.join(",")}` : "",
        r.uploadCode ? `올리기 ${r.uploadCode}` : "",
        r.errors[0] ? `오류 ${r.errors[0].message.replace(/\s+/g, " ").slice(0, 80)}` : "",
      ].filter(Boolean);
      console.log(
        `${t(r.createdAt)}  ${r.id}  [${state}]  ${r.where} · ${r.userName} · ${r.spaceName ?? "-"} · ${Math.round(r.htmlBytes / 1024)}KB`,
      );
      if (what.length) console.log(`    ${what.join(" · ")}`);
    }
  } else if (cmd === "error" && arg) {
    const r = await getErrorReport(db, arg);
    if (!r) {
      console.log("찾을 수 없습니다.");
    } else {
      const file = `error-${r.id.slice(0, 8)}.html`;
      if (r.html) writeFileSync(file, r.html, "utf8");
      console.log(`받은 때 ${t(r.createdAt)} · 어디서 ${r.where} · ${r.platform} ${r.appVer}`);
      console.log(`공간 ${r.spaceId ?? "-"} · 앱 ${r.appId ?? "-"}`);
      console.log(
        `고침 ${t(r.fixedAt)}${r.fixNote ? ` · ${r.fixNote}` : ""} · 알려 드림 ${t(r.seenAt)}`,
      );
      if (r.category)
        console.log(`종류: ${CATEGORY_LABEL[r.category]}${r.step ? ` · 단계 ${r.step}` : ""}`);
      if (r.comment) console.log(`덧붙인 말: ${r.comment}`);
      if (r.idea) console.log(`설명: ${r.idea}`);
      if (r.issues.length) console.log(`검사 항목: ${r.issues.join(", ")}`);
      if (r.uploadCode) console.log(`올리기 실패: ${r.uploadCode}`);
      for (const e of r.errors) console.log(`  [${e.kind}] ${e.message}`);
      console.log(r.html ? `코드를 ${file} 로 저장했습니다.` : "함께 온 코드는 없습니다.");
    }
  } else if (cmd === "fixed" && arg) {
    const ok = await markFixed(db, arg, rest.join(" ") || null, new Date());
    console.log(
      ok ? "고쳤다고 표시했습니다. 다음 방문 때 보낸 사람에게 알려 드립니다." : "찾을 수 없습니다.",
    );
  } else if (cmd === "feedback" && arg === "tpl" && !rest[0]) {
    // 템플릿별 '고쳐 주세요' 수
    const rows = await countFixByTemplate(db);
    if (rows.length === 0) console.log("템플릿을 고쳐 달라는 요청이 없습니다.");
    for (const r of rows) {
      const tpl = r.templateId ? findTemplate(r.templateId) : undefined;
      console.log(
        `${String(r.n).padStart(4)}개 (답 안 함 ${r.open})  ${tpl ? `${tpl.emoji} ${tpl.name}` : "?"}  ${r.templateId}`,
      );
    }
    console.log("템플릿 하나만 보기: mod feedback tpl <templateId>");
  } else if (cmd === "feedback") {
    const templateId = arg === "tpl" ? rest[0] : undefined;
    const rows = await listFeedback(db, { all: arg === "all", templateId });
    if (rows.length === 0)
      console.log(
        templateId
          ? "이 템플릿을 고쳐 달라는 요청이 없습니다."
          : arg === "all"
            ? "받은 의견이 없습니다."
            : "답할 의견이 없습니다.",
      );
    for (const r of rows) {
      const state = r.repliedAt ? `답함 ${t(r.repliedAt)}${r.seenAt ? " · 봄" : ""}` : "새것";
      const where = [r.templateId, r.spaceKind, r.from, r.platform].filter(Boolean).join(" · ");
      console.log(`${t(r.createdAt)}  ${r.id}  [${state}]  ${r.kind} · ${r.userName} · ${where}`);
      console.log(`    ${r.text.replace(/\s+/g, " ")}`);
      if (r.reply) console.log(`    → ${r.reply}`);
    }
  } else if (cmd === "reply" && arg) {
    const ok = await replyFeedback(db, arg, rest.join(" "), new Date());
    console.log(
      ok
        ? "답했습니다. 다음 방문 때 보낸 사람 홈에 보입니다."
        : rest.length === 0
          ? "답을 적어 주세요: mod reply <id> <답>"
          : "찾을 수 없습니다.",
    );
  } else if (cmd === "store") {
    const filter = AdminStoreFilter.parse(arg ?? "review");
    const rows = await adminList(db, filter);
    if (rows.length === 0) console.log("해당하는 스토어 앱이 없습니다.");
    for (const r of rows) {
      const state = `${r.status}${r.pending ? " · 검수 대기" : ""}${r.reports ? ` · 신고 ${r.reports}` : ""}`;
      console.log(
        `${r.submittedAt.slice(0, 16).replace("T", " ")}  ${r.id}  [${state}]  ${r.emoji} ${r.name} · ${TEMPLATE_CATEGORY_LABEL[r.category]} · ${r.nick} · v${r.version}`,
      );
      console.log(`    ${r.description}`);
    }
  } else if (cmd === "store-approve" && arg) {
    const out = await adminApprove(db, arg, new Date());
    console.log(`승인했습니다(v${out.version}). 썸네일은 검수함에서 '다시 찍기'로 찍어 주세요.`);
  } else if (cmd === "store-reject" && arg) {
    if (rest.length === 0) {
      console.log("사유를 적어 주세요: mod store-reject <id> <사유>");
    } else {
      await adminReject(db, arg, rest.join(" ").slice(0, 300), new Date());
      console.log("반려했습니다. 다음 방문 때 만든 사람 홈에 사유가 보입니다.");
    }
  } else {
    console.error(USAGE);
    process.exitCode = 1;
  }
} finally {
  await close();
}
