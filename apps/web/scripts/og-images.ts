/**
 * 공유 링크 미리보기(OG) 이미지를 미리 그립니다: 테마 8개 × 대표 이모지(server/og.ts 의 OG_EMOJIS).
 * 결과는 public/og/{테마}-{이모지 코드}.png 이고 저장소에 함께 커밋합니다(배포 때 다시 그리지 않음).
 * 디자인을 바꾸면 다시 실행하고 server/og.ts 의 OG_IMAGE_VERSION 을 올립니다.
 *
 *   pnpm --filter @ourkit/web og:images
 *
 * 이모지 그림: Fluent Emoji Flat(MIT, © Microsoft) — 기기 이모지 글꼴은 배포 이미지에 쓰지 않습니다.
 * 글꼴: Jua(SIL OFL 1.1)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { THEMES, type ThemePreset } from "@ourkit/tokens";
import { chromium } from "@playwright/test";
import { OG_EMOJIS, OG_IMAGE_SIZE, emojiSlug, ogImageFile } from "../server/og";

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "public");

interface IconSet {
  width?: number;
  height?: number;
  icons: Record<string, { body: string; width?: number; height?: number }>;
}
const icons: IconSet = require("@iconify-json/fluent-emoji-flat/icons.json");
const chars: Record<string, string> = require("@iconify-json/fluent-emoji-flat/chars.json");

function emojiSvg(emoji: string): string {
  const name = chars[emojiSlug(emoji)];
  const icon = name ? icons.icons[name] : undefined;
  if (!icon) throw new Error(`Fluent Emoji 에 없는 이모지: ${emoji}`);
  const w = icon.width ?? icons.width ?? 16;
  const h = icon.height ?? icons.height ?? 16;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${icon.body}</svg>`;
}

const juaLatin = readFileSync(
  require.resolve("@fontsource/jua/files/jua-latin-400-normal.woff2"),
).toString("base64");

const rgb = (v: string, a = 1) => `rgb(${v} / ${a})`;

function page(theme: ThemePreset, emoji: string): string {
  const { width, height } = OG_IMAGE_SIZE;
  // 어두운 테마는 원을 살짝 밝게, 밝은 테마는 흰 원
  const circle = theme.dark ? rgb(theme.surface) : "#ffffff";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Jua; src: url(data:font/woff2;base64,${juaLatin}) format("woff2"); }
* { margin: 0; box-sizing: border-box; }
html, body { width: ${width}px; height: ${height}px; }
body {
  background: ${rgb(theme.bg)};
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  position: relative; overflow: hidden;
}
.dot { position: absolute; border-radius: 9999px; background: ${rgb(theme.line, theme.dark ? 0.5 : 0.9)}; }
.circle {
  width: 340px; height: 340px; border-radius: 9999px; background: ${circle};
  display: flex; align-items: center; justify-content: center;
  box-shadow: 0 18px 40px ${theme.dark ? "rgb(0 0 0 / 0.35)" : rgb(theme.text, 0.08)};
}
.circle svg { width: 210px; height: 210px; }
.brand {
  margin-top: 34px; font-family: Jua; font-size: 54px; letter-spacing: 1px;
  color: ${rgb(theme.text, 0.85)};
}
</style></head><body>
<div class="dot" style="width:220px;height:220px;left:-60px;top:-70px"></div>
<div class="dot" style="width:140px;height:140px;right:90px;top:60px"></div>
<div class="dot" style="width:260px;height:260px;right:-90px;bottom:-110px"></div>
<div class="dot" style="width:90px;height:90px;left:150px;bottom:70px"></div>
<div class="circle">${emojiSvg(emoji)}</div>
<div class="brand">Ourkit</div>
</body></html>`;
}

async function main() {
  const browser = await chromium.launch();
  const tab = await browser.newPage({ viewport: OG_IMAGE_SIZE, deviceScaleFactor: 1 });
  let n = 0;
  for (const theme of THEMES) {
    for (const emoji of OG_EMOJIS) {
      await tab.setContent(page(theme, emoji));
      await tab.evaluate(() => document.fonts.ready);
      const file = join(outDir, ogImageFile(theme.id, emoji));
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, await tab.screenshot({ type: "png" }));
      n++;
    }
  }
  await browser.close();
  console.log(`OG 이미지 ${n}개를 ${join(outDir, "og")} 에 그렸습니다.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
