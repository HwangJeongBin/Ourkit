// 스토어 목업(파스텔 바탕 + 기운 폰, A+B 조합) 다섯 장을 1080×1920 PNG로 뽑는다.
// 쓰는 법: node apps/mobile/store/mockup-src/render.cjs
// 화면 원본은 ../screenshots-tall/ (STORE_SHOTS=tall npx playwright test store-shots), 결과는 ../mockups/.
const path = require("path");
const { chromium } = require(require.resolve("@playwright/test", { paths: [path.join(__dirname, "../../../web")] }));

const src = path.join(__dirname, "index.html");
const out = path.join(__dirname, "../mockups");
const names = ["01-space", "02-templates", "03-bucket-list", "04-share-link", "05-guest-quiz"];

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 2200 }, deviceScaleFactor: 1 });
  await p.goto("file:///" + src.replace(/\\/g, "/"));
  await p.addStyleTag({ content: ".five{display:block!important}.five .s{width:1080px;border-radius:0;box-shadow:none;margin:0 0 20px}" });
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(1500);
  const els = await p.$$(".five .s");
  for (let i = 0; i < els.length; i++) {
    await els[i].screenshot({ path: path.join(out, names[i] + ".png") });
    console.log(names[i] + ".png");
  }
  await b.close();
})();
