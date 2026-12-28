import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const STRUCTURES = ["none", "no-frame-src", "current"] as const;
export type Structure = (typeof STRUCTURES)[number];
export const STRUCTURE_NAME: Record<Structure, string> = {
  none: "격리하지 않은 화면",
  "no-frame-src": "iframe 이동을 막기 전",
  current: "지금 구조",
};
export const ATTACKS = [
  { id: "1", name: "로그인 권한으로 서비스 API 호출" },
  { id: "2", name: "서비스 화면의 내용 읽기" },
  { id: "3", name: "다른 앱의 저장소 읽기" },
  { id: "4", name: "외부 서버로 fetch 전송" },
  { id: "5", name: "외부 서버로 폼 전송" },
  { id: "6", name: "서비스 화면 전체를 다른 주소로 이동" },
  { id: "7", name: "메시지를 조작해 다른 앱의 데이터 요청" },
  { id: "8", name: "iframe을 외부 주소로 이동" },
] as const;

export const REPEAT = Number(process.env.ISOLATION_REPEAT ?? 5);
/** git 에 넣지 않는 결과 폴더 */
export const RESULTS = fileURLToPath(new URL("../../isolation-results", import.meta.url));
export const OUT_DIR = `${RESULTS}/runs`;

export interface RunResult {
  structure: Structure;
  round: number;
  browser: string;
  /** open: 실제로 뚫렸는지, result·detail: 앱의 표에 나온 것 */
  attacks: Record<string, { open: boolean; result: string; detail: string }>;
  api: { read: boolean; wrote: boolean };
  normal: { restored: boolean; reloadInApp: boolean; unmodified: boolean };
  /** 막힌 뒤 실행 칸이 오류 화면으로 남아 새로고침한 횟수 */
  reloads: number;
  /** 테스트 서버가 받은 요청(공격 번호:방식) */
  received: string[];
}

/** 회차별 결과를 모아 표(markdown)로 만듭니다. 잰 횟수가 모자라면 모자란 대로 보입니다. */
export function summarize(runs: RunResult[]): string {
  const of = (s: Structure) => runs.filter((r) => r.structure === s);
  const row = (name: string, count: (r: RunResult) => boolean) =>
    `| ${name} | ${STRUCTURES.map((s) => `${of(s).filter(count).length}/${of(s).length}`).join(" | ")} |`;
  const head = (first: string) => [
    `| ${first} | ${STRUCTURES.map((s) => STRUCTURE_NAME[s]).join(" | ")} |`,
    "| --- | --- | --- | --- |",
  ];
  return [
    `브라우저: ${[...new Set(runs.map((r) => r.browser))].join(", ")}`,
    "",
    ...head("공격(뚫린 횟수/잰 횟수)"),
    ...ATTACKS.map((a) => row(`${a.id}. ${a.name}`, (r) => r.attacks[a.id]?.open === true)),
    "",
    ...head("정상 기능(된 횟수/잰 횟수)"),
    row("localStorage 저장, 화면 새로고침 뒤 복원", (r) => r.normal.restored),
    row("앱 안 새로고침(location.reload) 뒤 복원", (r) => r.normal.reloadInApp),
    row("앱 코드 수정 없이 동작", (r) => r.normal.unmodified && r.normal.restored),
    "",
  ].join("\n");
}

/** Playwright globalSetup: 지난 결과를 지우고, 끝나면 이번 결과만 모읍니다. */
export default function setup() {
  rmSync(OUT_DIR, { recursive: true, force: true });
  return () => {
    if (!existsSync(OUT_DIR)) return;
    const runs = readdirSync(OUT_DIR)
      .sort()
      .map((f) => JSON.parse(readFileSync(`${OUT_DIR}/${f}`, "utf8")) as RunResult);
    const md = summarize(runs);
    writeFileSync(`${RESULTS}/summary.md`, md);
    console.log(`\n${md}\n회차별 원본: ${OUT_DIR}`);
  };
}
