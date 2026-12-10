// 앱 화면을 만들고 Android 프로젝트로 옮깁니다(pnpm --filter @ourkit/mobile build).
// Firebase 설정(android/app/google-services.json)이 있을 때만 알림 기능을 켭니다(없이 켜면 앱이 멈춤).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const push = existsSync(new URL("../android/app/google-services.json", import.meta.url));
console.log(
  push
    ? "[mobile] google-services.json 있음 → 알림 켬"
    : "[mobile] google-services.json 없음 → 알림 없이 만듦",
);

function run(cmd, env = {}) {
  const r = spawnSync(cmd, {
    stdio: "inherit",
    shell: true,
    cwd: here,
    env: { ...process.env, ...env },
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
run("pnpm --filter @ourkit/web run build:app", { VITE_PUSH: push ? "1" : "0" });
run("pnpm exec cap sync android");
