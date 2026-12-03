// 배포한 Worker 의 응답 시간을 이 컴퓨터(서울)에서 잽니다. 의존성 없이 Node 22 로 실행합니다.
//   node scripts/measure.mjs --base https://ourkit.<서브도메인>.workers.dev --link <질문·답변 앱 링크 토큰> --label smart
// 링크는 '질문·답변' 앱에서 켠 링크여야 합니다. 쓰기 측정은 답변을 하나 쓰고 바로 지웁니다.
// 빈도 제한(참여자 쓰기 분당 30회) 안에 들도록 쓰기는 기본 10회(쓰기+지우기 20번)만 합니다.
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    base: { type: "string" },
    link: { type: "string" },
    label: { type: "string", default: "" },
    n: { type: "string", default: "20" },
    writes: { type: "string", default: "10" },
  },
});
if (!values.base || !values.link) {
  console.error(
    "사용법: node scripts/measure.mjs --base <주소> --link <링크 토큰> [--label 이름] [--n 20]",
  );
  process.exit(1);
}
const base = values.base.replace(/\/$/, "");
const token = values.link;
const N = Number(values.n);
const W = Number(values.writes);

async function timed(path, init = {}) {
  const t0 = performance.now();
  const res = await fetch(`${base}${path}`, init);
  const body = await res.text();
  const ms = performance.now() - t0;
  return {
    ms,
    status: res.status,
    body,
    placement: res.headers.get("cf-placement") ?? "-",
    colo: (res.headers.get("cf-ray") ?? "").split("-")[1] ?? "-",
  };
}

const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { min: s[0], p50: q(0.5), p90: q(0.9) };
};

const rows = [];
async function measure(name, n, fn, expect) {
  for (let i = 0; i < 3; i++) await fn(); // 연결·isolate 데우기
  const ms = [];
  let last;
  for (let i = 0; i < n; i++) {
    last = await fn();
    if (last.status !== expect)
      throw new Error(`${name}: ${last.status} ${last.body.slice(0, 200)}`);
    ms.push(last.ms);
  }
  rows.push({ name, n, ...stats(ms), placement: last.placement, colo: last.colo });
}

// 참여자 준비(참여는 분당 10회 제한이라 한 번만)
const join = await timed(`/v1/l/${token}/join`, {
  method: "POST",
  headers: { "content-type": "application/json", "x-ourkit-participant": "new" },
  body: JSON.stringify({ nickname: "측정" }),
});
if (join.status !== 201) throw new Error(`참여 실패 ${join.status} ${join.body}`);
const participant = JSON.parse(join.body).participantToken;
const ph = { "x-ourkit-participant": participant };
const info = JSON.parse((await timed(`/v1/l/${token}`, { headers: ph })).body);
const questionId = info.config?.questions?.[0]?.id;
if (info.engine !== "qna" || !questionId) throw new Error("질문·답변 앱의 링크가 아닙니다.");

await measure("정적 파일 / (Worker 안 거침)", N, () => timed("/"), 200);
await measure("/health (Worker, DB 없음)", N, () => timed("/health"), 200);
await measure("미리보기 (DB 쿼리 1)", N, () => timed(`/v1/public/l/${token}/preview`), 200);
await measure(
  "답변 목록 (DB 쿼리 2)",
  N,
  () => timed(`/v1/l/${token}/data/collections/answers`, { headers: ph }),
  200,
);

const add = [];
const del = [];
let lastPlacement = "-";
let lastColo = "-";
for (let i = 0; i < W; i++) {
  const a = await timed(`/v1/l/${token}/data/collections/answers`, {
    method: "POST",
    headers: { ...ph, "content-type": "application/json" },
    body: JSON.stringify({ questionId, text: `측정 ${i}` }),
  });
  if (a.status !== 201) throw new Error(`쓰기 실패 ${a.status} ${a.body}`);
  const id = JSON.parse(a.body).id;
  const d = await timed(`/v1/l/${token}/data/collections/answers/${id}`, {
    method: "DELETE",
    headers: ph,
  });
  if (d.status !== 200) throw new Error(`지우기 실패 ${d.status} ${d.body}`);
  if (i > 0) {
    add.push(a.ms);
    del.push(d.ms);
  }
  lastPlacement = a.placement;
  lastColo = a.colo;
}
rows.push({
  name: "답변 쓰기 (트랜잭션, 쿼리 7)",
  n: add.length,
  ...stats(add),
  placement: lastPlacement,
  colo: lastColo,
});
rows.push({
  name: "답변 지우기 (트랜잭션)",
  n: del.length,
  ...stats(del),
  placement: lastPlacement,
  colo: lastColo,
});

const f = (x) => `${Math.round(x)}ms`;
console.log(`\n## ${values.label || "측정"} — ${base} (${new Date().toISOString()})`);
console.log("| 요청 | 횟수 | 최소 | 중앙값 | p90 | cf-placement | colo |");
console.log("|---|---|---|---|---|---|---|");
for (const r of rows) {
  console.log(
    `| ${r.name} | ${r.n} | ${f(r.min)} | ${f(r.p50)} | ${f(r.p90)} | ${r.placement} | ${r.colo} |`,
  );
}
