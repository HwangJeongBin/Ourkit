// 기본 HTML 템플릿 묶기: packages/schema/templates/{id}.html 의 <!--@style-->·<!--@script--> 자리에
// 공통 _base.css·_base.js 를 넣어 packages/schema/src/html-templates.gen.ts 로 씁니다.
//   node scripts/gen-html-templates.mjs          → 파일 새로 쓰기
//   node scripts/gen-html-templates.mjs --check  → 결과가 다르면 실패(테스트에서 신선도 확인)
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "packages/schema/templates");
const out = join(root, "packages/schema/src/html-templates.gen.ts");
const lf = (s) => s.replace(/\r\n/g, "\n");
const read = (f) => lf(readFileSync(join(dir, f), "utf8"));

export function build() {
  const css = read("_base.css").trimEnd();
  const js = read("_base.js").trimEnd();
  const ids = readdirSync(dir)
    .filter((f) => f.endsWith(".html"))
    .map((f) => f.slice(0, -5))
    .sort();
  const entries = ids.map((id) => {
    const src = read(`${id}.html`);
    for (const mark of ["<!--@style-->", "<!--@script-->"]) {
      if (src.split(mark).length !== 2)
        throw new Error(`${id}.html: ${mark} 가 정확히 한 번 있어야 해요`);
    }
    const html = src
      .replace("<!--@style-->", () => `<style>\n${css}\n</style>`)
      .replace("<!--@script-->", () => `<script>\n${js}\n</script>`);
    return `  ${JSON.stringify(id)}: ${JSON.stringify(html)},`;
  });
  return [
    "// 자동 생성 파일입니다. 고치지 말고 packages/schema/templates/ 를 고친 뒤",
    "// `pnpm gen:templates` 를 실행하세요.",
    "export const HTML_TEMPLATES: Readonly<Record<string, string>> = {",
    ...entries,
    "};",
    "",
  ].join("\n");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const next = build();
  if (process.argv.includes("--check")) {
    let cur = "";
    try {
      cur = lf(readFileSync(out, "utf8"));
    } catch {}
    if (cur !== next) {
      console.error("html-templates.gen.ts 가 오래됐어요. `pnpm gen:templates` 를 실행하세요.");
      process.exit(1);
    }
    console.log("html-templates.gen.ts 최신");
  } else {
    writeFileSync(out, next);
    console.log("html-templates.gen.ts 를 썼어요");
  }
}
