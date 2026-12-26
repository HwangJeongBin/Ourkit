// 운영 배포: 화면 빌드 → wrangler deploy. 배포한 버전에 git 커밋을 붙입니다(docs/incident-pipeline-design.md 8.1).
//   - 버전 태그 = git 짧은 sha. 배포에 들어가는 코드에 커밋 안 된 변경이 있으면 "-dirty" 를 붙이고 경고만 합니다
//     (다른 작업의 파일이 열려 있을 수 있어 막지는 않습니다. 테스트 파일은 배포에 안 들어가므로 셈하지 않습니다).
//   - 버전 메시지 = 커밋 제목(100자까지). `wrangler deployments list` 에 배포 기록으로 남습니다.
//   - 화면의 사용 기록 app_ver 도 같은 값으로 맞춥니다.
// 사용: pnpm --filter @ourkit/worker run deploy  (wrangler 옵션을 더하려면 뒤에 붙임. 예: -- --dry-run)
import { execFileSync, execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

const sha = git(["rev-parse", "--short", "HEAD"]);
const changed = git([
  "status",
  "--porcelain",
  "--",
  ":(top)apps",
  ":(top)packages",
  ":(exclude,glob,top)**/test/**",
  ":(exclude,glob,top)**/e2e/**",
  ":(exclude,glob,top)**/*.test.ts",
  ":(exclude,glob,top)**/*.test.tsx",
  ":(exclude,glob,top)apps/mobile/**",
  ":(exclude,glob,top)**/*.md",
]);
const tag = changed ? `${sha}-dirty` : sha;
const subject = git(["log", "-1", "--format=%s"]);
const message = (changed ? `[dirty] ${subject}` : subject).slice(0, 100);

if (changed) {
  console.warn(
    `\n⚠ 커밋 안 된 변경을 담아 배포합니다(태그 ${tag}). 원인 커밋 찾기가 부정확해질 수 있습니다:`,
  );
  console.warn(`${changed}\n`);
}
console.log(`배포 버전 태그: ${tag}\n메시지: ${message}\n`);

execSync("node scripts/build-web.mjs", {
  stdio: "inherit",
  env: { ...process.env, VITE_APP_VER: tag },
});

// 셸을 거치지 않고 wrangler 를 부릅니다(커밋 제목의 따옴표·공백이 그대로 전달되도록).
const wrangler = fileURLToPath(
  new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url),
);
execFileSync(
  process.execPath,
  [wrangler, "deploy", "--tag", tag, "--message", message, ...process.argv.slice(2)],
  { stdio: "inherit" },
);
