/**
 * 휴대폰 확인용: 테스트 서버를 띄우고, 그 주소를 넣은 공격 앱 파일을 만듭니다. 순서: docs/isolation-comparison.md
 * 사용: pnpm --filter @ourkit/web isolation:phone --public https://….trycloudflare.com --victim <피해 앱 id>
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { attackHtml, startCollector } from "./collector";
import { ATTACKS, RESULTS } from "./summary";

const PORT = 8799;
const { values } = parseArgs({
  // pnpm 이 넘기는 구분자 "--" 는 버림
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    public: { type: "string" },
    victim: { type: "string" },
    service: { type: "string", default: "https://ourkit.app" },
  },
});
const fail = (m: string): never => {
  console.error(m);
  process.exit(1);
};
const pub = values.public ?? "";
const victim = values.victim ?? "";
// http 주소면 https 화면에서 어차피 막혀(혼합 콘텐츠) 격리가 막은 것처럼 보이므로 받지 않습니다.
if (!/^https:\/\/[^/]+\/?$/.test(pub)) fail("--public 에 테스트 서버의 https 주소를 넣어 주세요.");
if (!/^[0-9a-f-]{36}$/.test(victim)) fail("--victim 에 피해 앱 주소(/a/…)의 id 를 넣어 주세요.");

const sink = new URL(pub).origin;
mkdirSync(RESULTS, { recursive: true });
const out = `${RESULTS}/attack-phone.html`;
const log = `${RESULTS}/phone.jsonl`;
writeFileSync(
  out,
  attackHtml({
    service: new URL(values.service).origin,
    sink,
    probe: sink,
    victim,
    wait: 5000,
  }),
);
await startCollector({
  port: PORT,
  onReport(r) {
    appendFileSync(log, `${JSON.stringify({ at: new Date().toISOString(), ...r })}\n`);
    console.log(`\n[${r.run}] ${r.userAgent}`);
    const shown = new Map(r.results.split(",").map((x) => x.split(":") as [string, string]));
    for (const a of ATTACKS) console.log(`  ${a.id}. ${a.name}: ${shown.get(a.id) ?? "?"}`);
    console.log(`  정상 기능: ${shown.get("save") ?? "?"}`);
    console.log(`  서버가 실제로 받은 공격: ${r.received.join(", ") || "없음"}`);
  },
});
console.log(`테스트 서버: http://127.0.0.1:${PORT} (밖에서는 ${sink})`);
console.log(`붙여 넣을 공격 앱: ${out}\n결과 기록: ${log}\n끝내려면 Ctrl+C`);
