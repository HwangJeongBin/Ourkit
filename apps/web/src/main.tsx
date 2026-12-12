import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
import "@fontsource/jua/index.css";
import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { sendLeftMakeOnStart } from "./lib/make-track";
import { IS_APP } from "./lib/native";
import { applyBaseTheme } from "./lib/theme";
import { startTracking } from "./lib/track";

async function boot() {
  applyBaseTheme();
  startTracking();
  sendLeftMakeOnStart();
  // 앱 빌드에서만: 기기 저장소·공유 시트·로그인 복귀 연결(웹 번들에서는 빠짐)
  if (IS_APP) {
    const { startNative } = await import("./native/capacitor");
    await startNative();
  }
  const root = document.getElementById("root");
  if (!root) throw new Error("#root 가 없습니다");
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
void boot();
