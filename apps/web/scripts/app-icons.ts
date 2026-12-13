/**
 * 앱 아이콘·시작 화면·스토어 이미지를 미리 그립니다(4-6). 결과는 저장소에 함께 커밋합니다.
 *
 *   pnpm --filter @ourkit/web app:icons
 *
 * - Android 런처 아이콘: mipmap-*\/ic_launcher(.png, _round, _foreground) + 적응형 배경색
 * - Android 시작 화면: drawable*\/splash.png(크림 배경 + 바구니), Android 12+ 는 styles.xml 이 아이콘을 씀
 * - Play 스토어: apps/mobile/store/icon-512.png, feature-graphic.png(1024×500)
 *
 * 그림: Fluent Emoji Flat 의 바구니 🧺(MIT, © Microsoft) — 로그인 화면 로고와 같은 이모지.
 * 글꼴: Jua(SIL OFL 1.1). 색: @ourkit/tokens 의 기본 테마(크림)와 강조색(코랄).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ACCENTS, THEMES } from "@ourkit/tokens";
import { type Page, chromium } from "@playwright/test";

const require = createRequire(import.meta.url);
const webRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const mobileRoot = join(webRoot, "..", "mobile");
const res = join(mobileRoot, "android", "app", "src", "main", "res");
const storeDir = join(mobileRoot, "store");

interface IconSet {
  width?: number;
  height?: number;
  icons: Record<string, { body: string; width?: number; height?: number }>;
}
const icons: IconSet = require("@iconify-json/fluent-emoji-flat/icons.json");
const basket = icons.icons.basket;
if (!basket) throw new Error("Fluent Emoji 에 basket 이 없음");
const vw = basket.width ?? icons.width ?? 16;
const vh = basket.height ?? icons.height ?? 16;
const basketSvg = (size: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${vw} ${vh}">${basket.body}</svg>`;

const hex = (rgb: string) =>
  `#${rgb
    .split(" ")
    .map((n) => Number(n).toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase()}`;
const creamTheme = THEMES.find((t) => t.id === "cream");
const coral = ACCENTS.find((a) => a.id === "coral");
if (!creamTheme || !coral) throw new Error("기본 테마·강조색을 찾지 못함");
// 함수 안에서도 있는 값으로 보이게 따로 담음
const cream = creamTheme;
const ICON_BG = hex(coral.rgb);
const SPLASH_BG = hex(cream.bg);
const TEXT = hex(cream.text);

const juaCss = pathToFileURL(require.resolve("@fontsource/jua/index.css")).href;

/** 바구니 하나를 가운데 둔 정사각형/직사각형. shape: 배경 모양, scale: 짧은 변 대비 바구니 크기. */
function iconHtml(
  w: number,
  h: number,
  opts: { bg: string | null; shape: "square" | "rounded" | "circle"; scale: number },
) {
  const radius = opts.shape === "circle" ? "50%" : opts.shape === "rounded" ? "22%" : "0";
  const size = Math.round(Math.min(w, h) * opts.scale);
  return `<!doctype html><html><head><meta charset="utf-8"><style>
* { margin: 0; }
html, body { width: ${w}px; height: ${h}px; background: transparent; }
.box { width: ${w}px; height: ${h}px; border-radius: ${radius}; background: ${opts.bg ?? "transparent"};
  display: flex; align-items: center; justify-content: center; overflow: hidden; }
</style></head><body><div class="box">${basketSvg(size)}</div></body></html>`;
}

function featureHtml() {
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${juaCss}"><style>
* { margin: 0; box-sizing: border-box; }
html, body { width: 1024px; height: 500px; }
body { background: ${SPLASH_BG}; display: flex; align-items: center; justify-content: center; gap: 56px;
  position: relative; overflow: hidden; font-family: Jua, sans-serif; color: ${TEXT}; }
.dot { position: absolute; border-radius: 9999px; background: rgb(${cream.line} / 0.9); }
.tile { width: 240px; height: 240px; border-radius: 56px; background: ${ICON_BG};
  display: flex; align-items: center; justify-content: center; box-shadow: 0 18px 40px rgb(${cream.text} / 0.12); }
h1 { font-size: 92px; font-weight: 400; letter-spacing: 1px; }
p { margin-top: 14px; font-size: 38px; color: rgb(${cream.text} / 0.72); }
</style></head><body>
<div class="dot" style="width:220px;height:220px;left:-70px;top:-80px"></div>
<div class="dot" style="width:120px;height:120px;right:120px;top:40px"></div>
<div class="dot" style="width:260px;height:260px;right:-100px;bottom:-130px"></div>
<div class="tile">${basketSvg(156)}</div>
<div><h1>Ourkit</h1><p>우리끼리 쓰는 작은 앱,<br>템플릿으로 뚝딱</p></div>
</body></html>`;
}

const tmp = join(webRoot, "node_modules", ".cache", "app-icons");
mkdirSync(tmp, { recursive: true });

async function shot(page: Page, html: string, w: number, h: number, out: string) {
  await page.setViewportSize({ width: w, height: h });
  // file:// 로 열어야 글꼴 CSS(node_modules) 를 읽을 수 있음
  const file = join(tmp, "page.html");
  writeFileSync(file, html);
  await page.goto(pathToFileURL(file).href);
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(dirname(out), { recursive: true });
  await page.screenshot({ path: out, omitBackground: true });
}

// 런처 아이콘: 48dp(전체) / 108dp(적응형 앞그림, 가운데 66dp 안전 영역)
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 } as const;
const SPLASHES: [string, number, number][] = [
  ["drawable", 480, 320],
  ["drawable-land-mdpi", 480, 320],
  ["drawable-land-hdpi", 800, 480],
  ["drawable-land-xhdpi", 1280, 720],
  ["drawable-land-xxhdpi", 1600, 960],
  ["drawable-land-xxxhdpi", 1920, 1280],
  ["drawable-port-mdpi", 320, 480],
  ["drawable-port-hdpi", 480, 800],
  ["drawable-port-xhdpi", 720, 1280],
  ["drawable-port-xxhdpi", 960, 1600],
  ["drawable-port-xxxhdpi", 1280, 1920],
];

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [d, k] of Object.entries(DENSITIES)) {
    const dir = join(res, `mipmap-${d}`);
    const full = Math.round(48 * k);
    const fg = Math.round(108 * k);
    await shot(
      page,
      iconHtml(full, full, { bg: ICON_BG, shape: "rounded", scale: 0.66 }),
      full,
      full,
      join(dir, "ic_launcher.png"),
    );
    await shot(
      page,
      iconHtml(full, full, { bg: ICON_BG, shape: "circle", scale: 0.62 }),
      full,
      full,
      join(dir, "ic_launcher_round.png"),
    );
    await shot(
      page,
      iconHtml(fg, fg, { bg: null, shape: "square", scale: 0.5 }),
      fg,
      fg,
      join(dir, "ic_launcher_foreground.png"),
    );
  }
  writeFileSync(
    join(res, "values", "ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <!-- scripts/app-icons.ts 가 씀: 코랄(@ourkit/tokens) -->\n    <color name="ic_launcher_background">${ICON_BG}</color>\n    <color name="splash_background">${SPLASH_BG}</color>\n</resources>\n`,
  );
  for (const [dir, w, h] of SPLASHES) {
    await shot(
      page,
      iconHtml(w, h, { bg: SPLASH_BG, shape: "square", scale: 0.28 }),
      w,
      h,
      join(res, dir, "splash.png"),
    );
  }
  // Play 는 512×512 정사각형을 받아 모서리를 직접 둥글게 깎음
  await shot(
    page,
    iconHtml(512, 512, { bg: ICON_BG, shape: "square", scale: 0.62 }),
    512,
    512,
    join(storeDir, "icon-512.png"),
  );
  await shot(page, featureHtml(), 1024, 500, join(storeDir, "feature-graphic.png"));
  await browser.close();
  console.log(`아이콘 배경 ${ICON_BG}, 시작 화면 ${SPLASH_BG} — ${res}, ${storeDir}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
