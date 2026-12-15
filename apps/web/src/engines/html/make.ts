import {
  APP_TITLE_MAX,
  type AgeGroup,
  HTML_MAX_BYTES,
  type HtmlSecrets,
  extractSecrets,
  usesLocalStorage,
  utf8Bytes,
} from "@ourkit/schema";
import { RUN_CDN } from "../../../server/run";
import type { RunError } from "./messages";

/**
 * "AI로 만들기" 흐름의 순수 로직(화면 없이 테스트). 설계: docs/stage2-design.md 2장·7장.
 * - buildPrompt: 사용자가 복사해 AI 에 붙여 넣는 글
 * - cleanPasted: AI 답을 통째로 붙여 넣었을 때 코드 블록 표시(```) 떼기
 * - checkHtml: 올리기 전 검사(사람 말로 짧게)
 * - fixRequest: 실행 중 오류를 AI 에게 고쳐 달라고 보낼 문장
 */

export const AI_LINKS = [
  { name: "ChatGPT", url: "https://chatgpt.com/" },
  { name: "Claude", url: "https://claude.ai/new" },
] as const;

/**
 * 나이에 맞는 AI 링크(결정 2026-12-14). Claude 는 만 18세 이상만 쓸 수 있고(보호자 동의 길이 없음),
 * ChatGPT 는 만 13세 이상이면 보호자 허락을 받고 쓸 수 있어서, 만 18세 미만에게는 ChatGPT 만 보여 줍니다.
 */
export function aiLinksFor(ageGroup: AgeGroup) {
  return ageGroup === "adult" ? AI_LINKS : AI_LINKS.filter((l) => l.name === "ChatGPT");
}

/** 한 줄 설명 최대 길이 */
export const AI_IDEA_MAX = 300;

export function buildPrompt(idea: string): string {
  return `${promptFor(
    idea.trim().slice(0, AI_IDEA_MAX) || "내가 이어서 설명할게. 설명을 듣고 만들어 줘.",
  )}

${MAKE_GUIDE}`;
}

/**
 * 새 앱을 만들 때만 붙이는 "잘 만드는 법"(5+3). 템플릿처럼 바로 써 보고, 만든 사람이 앱 안에서 내용을 바꿀 수 있게.
 * 고치기·검사 고치기 글에는 넣지 않습니다(있던 기능을 그대로 두라고 했는데 편집 화면을 새로 만들지 않게).
 */
export const MAKE_GUIDE = `[잘 만드는 법]
A. 처음 열자마자 써 볼 수 있게 예시 내용(질문·선택지·항목·메뉴 등)을 채워 둬.
B. 앱의 내용은 코드에 박아 두지 말고 만든 사람이 앱 안에서 바꿀 수 있게 해.
   - 오른쪽 위 ⚙️ 버튼(ready() 의 me.canEdit 가 true 일 때만 보임) → 내용 편집 화면(추가·고치기·지우기)
   - ourkit.shared.set("settings", 값) 으로 저장하고, 저장한 게 없으면 예시 내용을 써.
   - 예: 밸런스 게임은 질문과 두 선택지, 퀴즈는 문제와 보기, 룰렛은 후보를 바꿀 수 있게.
   - 정답도 바꿀 수 있어야 하면 ourkit.secret.set({ answers: { 키: ["답"] } }) 로 저장(만든 사람만 됨).
C. 멤버 누구나 보탤 수 있는 것(메뉴 추가, 질문 올리기, 투표 등)은 collection 에 저장하고 누가 했는지 이름을 보여 줘.
D. 맨 위에 앱 이름과 한 줄 설명, 비어 있을 때 할 일 안내. 누르면 바로 화면이 바뀌게.
E. 360px 폭에서 옆으로 넘치지 않게, 버튼은 높이 44px 이상, 밝은 카드 모양으로.
F. alert·confirm·prompt 대신 화면 안에 짧은 안내를 띄워. ourkit 호출이 실패하면 화면에 알려 주고 앱은 계속 동작하게.`;

function promptFor(what: string): string {
  return `너는 휴대폰에서 쓰는 작은 웹앱을 만드는 개발자야. 아래 규칙을 지켜서 만들어 줘.

[만들 앱] ${what}

[규칙]
1. 결과는 HTML 파일 하나. 설명 없이 코드 블록 하나로, 처음부터 끝까지 전부 줘. 내가 복사해서 붙여 넣을 거야.
2. 휴대폰 세로 화면 기준, 글자는 한국어, 버튼은 크게.
3. 외부 라이브러리는 ${RUN_CDN.map((u) => u.replace("https://", "")).join(", ")} 에서만 불러와.
   fetch·XMLHttpRequest·localStorage·외부 API는 쓰지 마.
4. 저장과 친구들과 함께 쓰는 기능은 window.ourkit 으로만 해. 모든 함수는 await 해야 해.
   - await ourkit.ready() → { me: { name, canEdit } }          : canEdit = 만든 사람·편집자
   - await ourkit.members() → [{ name, isMe }]                : 함께 쓰는 사람들
   - ourkit.me.get(key) / ourkit.me.set(key, 값)            : 나만 보는 저장
   - ourkit.shared.get(key) / ourkit.shared.set(key, 값)    : 모두가 보는 설정(바꾸기는 만든 사람만)
   - ourkit.collection(이름).add(데이터) / .list() / .update(id, 데이터) / .remove(id)
       list 결과: [{ id, data, author: { name, isMe } }]     : 함께 쓰는 기록
   - ourkit.collection(이름).watch(목록 => 화면 다시 그리기)  : 누가 바꾸면 바로 반영(실시간)
   - ourkit.shared.watch(key, 값 => 화면 다시 그리기)          : 함께 쓰는 값이 바뀌면 바로 반영
   - ourkit.room.on("people", 사람들 => …)                    : 지금 앱을 보고 있는 사람 [{ name, isMe }]
   - ourkit.room.on("signal", (데이터, 보낸사람) => …) / ourkit.room.send(데이터)
       : 지금 보고 있는 사람에게만 가는 짧은 신호(하트·시작 신호 등, 2KB·1초 10개까지). 저장되지 않으니
         점수·기록은 room 이 아니라 collection·scores 에 저장해. 링크로 들어온 사람은 room 을 쓸 수 없어.
   - ourkit.scores(이름).submit(점수) / .top(10)             : 순위
       top 결과: [{ rank, name, score, isMe }]. 시간처럼 작을수록 좋은 점수는 submit(점수, { lowerIsBetter: true })
   - ourkit.secret.check(키, 답) → { correct }               : 정답 확인
   - ourkit.locked.open(키) → { open, content }              : 날짜·정답으로 잠긴 내용
   - ourkit.draw.manitto(키) → { giveTo } / ourkit.draw.pick(키, 후보들, 개수)
   - ourkit.draw.deal(키, 카드들, 나머지카드) → { card }      : 멤버마다 카드 한 장(각자 자기 것만 보임)
   - ourkit.photo.add(input.files[0]) → { id }                : 사진 올리기(자동으로 줄여 줌)
       img.src = await ourkit.photo.url(id) / ourkit.photo.list() → [{ id, author, canRemove }] / ourkit.photo.remove(id)
       사진 id 는 collection 기록 데이터에 함께 저장해. <img src> 에 다른 주소를 만들어 넣지 마.
5. 정답이나 숨길 내용은 HTML 본문·스크립트에 절대 쓰지 말고, 맨 끝에 아래 형식으로만 적어.
   <script type="application/ourkit-secrets">{ "answers": { "q1": ["답"] }, "locked": { "letter": { "content": "내용", "openAt": "2027-05-01" } } }</script>
6. window.ourkit 이 없으면(미리보기) 화면 위에 "Ourkit에 올리면 저장돼요"를 띄우고 임시로 메모리에서 동작하게 해.`;
}

/** AI 답에서 복사한 코드 블록 표시(```html … ```)를 뗍니다. 코드 블록이 아니면 앞뒤 공백만. */
export function cleanPasted(text: string): string {
  const t = text.trim();
  const m = /^```[\w-]*[^\S\n]*\n([\s\S]*?)\n?```$/.exec(t);
  return (m?.[1] ?? t).trim();
}

/** HTML 의 <title> 을 앱 제목 후보로(없으면 빈 문자열) */
export function guessTitle(html: string): string {
  const m = /<title[^>]*>([\s\S]*?)<\/title\s*>/i.exec(html);
  const raw = (m?.[1] ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return [...raw].slice(0, APP_TITLE_MAX).join("");
}

export type CheckLevel = "ok" | "info" | "warn" | "error";
/** 검사 항목의 짧은 이름(사용 기록 make_check 에 남김. 글 내용 대신) */
export type CheckCode =
  | "size_ok"
  | "empty"
  | "too_big"
  | "not_html"
  | "secrets_bad"
  | "cut"
  | "secrets_kept"
  | "empty_answer"
  | "local_only"
  | "network"
  | "blocked_host"
  | "no_save";
export interface CheckItem {
  level: CheckLevel;
  code: CheckCode;
  text: string;
  /** AI에게 고쳐 달라고 할 때 보낼 고칠 점(있으면 "고쳐 달라는 글 복사"에 들어감) */
  fix?: string;
  /** 코드가 없거나 잘려서 고칠 수 없을 때, 같은 AI 대화창에 이어서 보낼 짧은 말 */
  ask?: string;
}

/** AI가 코드 대신 설명만 줬거나, 일부만 복사해 왔을 때 */
export const ASK_WHOLE_CODE =
  "방금 말한 앱을 HTML 파일 하나로 된 전체 코드로 다시 줘. CSS와 JavaScript도 모두 그 파일 안에 넣고, 처음(<!doctype html>)부터 끝(</html>)까지 코드 블록 하나에 담아 줘.";
/** 코드가 중간에 끊겼을 때(AI 답 길이 제한, 휴대폰에서 일부만 선택) */
export const ASK_CUT_CODE =
  "코드가 중간에 끊겼어. 이어서 쓰지 말고, 처음(<!doctype html>)부터 끝(</html>)까지 전체 코드를 코드 블록 하나에 다시 줘. 설명은 빼고 코드만.";
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;
export interface HtmlCheck {
  /** 올릴 수 있는지(error 가 하나도 없음) */
  ok: boolean;
  items: CheckItem[];
  /** 비밀 블록을 뗀 HTML(미리보기에 씀). 검사에 실패하면 null */
  html: string | null;
  secrets: HtmlSecrets | null;
}

/**
 * window.ourkit 을 쓰는지. AI 는 흔히 `const api = window.ourkit || 임시` 처럼 다른 이름으로 받거나
 * `ourkit?.` · `const { collection } = ourkit` 로 쓰므로 `ourkit.` 글자만 찾으면 놓칩니다.
 */
const USES_OURKIT =
  /\b(?:window|globalThis|self)\s*(?:\.\s*ourkit\b|\[\s*["']ourkit["']\s*\])|\bourkit\s*(?:\?\.|\.|\[)|=\s*ourkit\b/;

const NETWORK = /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bsendBeacon\b/;
const EXTERNAL_SRC =
  /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']?(https?:)?\/\/([^/"'\s>]+)/gi;

function formatSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)}MB`
    : `${Math.max(1, Math.round(bytes / 1024))}KB`;
}

/** 허용하지 않은 곳에서 스크립트·스타일을 불러오는 주소의 호스트 */
export function blockedHosts(html: string): string[] {
  const allowed = new Set([
    ...RUN_CDN.map((u) => new URL(u).host),
    "fonts.googleapis.com",
    "fonts.gstatic.com",
  ]);
  const out = new Set<string>();
  for (const m of html.matchAll(EXTERNAL_SRC)) {
    const host = (m[2] ?? "").toLowerCase();
    if (host && !allowed.has(host)) out.add(host);
  }
  return [...out];
}

/** 올리기 전 검사. 서버도 같은 규칙(extractSecrets·크기)으로 다시 검사합니다. */
export function checkHtml(source: string): HtmlCheck {
  const items: CheckItem[] = [];
  const fail = (
    code: CheckCode,
    text: string,
    more: { fix?: string; ask?: string } = {},
  ): HtmlCheck => ({
    ok: false,
    items: [...items, { level: "error", code, text, ...more }],
    html: null,
    secrets: null,
  });
  if (!source.trim()) return fail("empty", "코드를 붙여 넣거나 파일을 올려 주세요.");
  const size = utf8Bytes(source);
  if (size > HTML_MAX_BYTES) {
    return fail("too_big", `파일이 너무 커요(${formatSize(size)}). 1MB 이하만 올릴 수 있어요.`, {
      fix: "코드 전체를 1MB 이하로 줄여 줘. 코드 안에 넣은 큰 그림(data:)은 빼고, 같은 내용이 반복되는 부분은 반복문으로 바꿔.",
    });
  }
  if (!/<[a-z!][^>]*>/i.test(source)) {
    return fail(
      "not_html",
      "앱 코드가 아닌 것 같아요. AI의 설명 글을 복사했거나, 코드의 일부만 복사했을 수 있어요.",
      { ask: ASK_WHOLE_CODE },
    );
  }
  const parsed = extractSecrets(source);
  if (!parsed.ok) {
    return fail("secrets_bad", parsed.message, {
      fix: `${parsed.detail} 규칙 5의 모양에 맞게 고쳐 줘.`,
    });
  }
  // 여는 태그만 있고 닫는 태그가 모자라면 끊긴 코드(대부분 화면이 하얗게 나옴)
  if (
    count(parsed.html, /<script\b/gi) > count(parsed.html, /<\/script\s*>/gi) ||
    (/<html\b/i.test(parsed.html) && !/<\/html\s*>/i.test(parsed.html))
  ) {
    items.push({
      level: "warn",
      code: "cut",
      text: "코드가 중간에 끊긴 것 같아요. 이대로 올리면 앱이 하얗게 나오거나 버튼이 동작하지 않을 수 있어요.",
      ask: ASK_CUT_CODE,
    });
  }
  items.push({ level: "ok", code: "size_ok", text: `크기 ${formatSize(size)} · 올릴 수 있어요` });

  const s = parsed.secrets;
  const answers = s ? Object.keys(s.answers).length : 0;
  const locked = s ? Object.keys(s.locked).length : 0;
  if (answers + locked > 0) {
    const parts = [
      answers ? `비밀 정답 ${answers}개` : "",
      locked ? `잠긴 내용 ${locked}개` : "",
    ].filter(Boolean);
    items.push({
      level: "info",
      code: "secrets_kept",
      text: `${parts.join("와 ")}를 따로 보관했어요. 앱 화면에는 보이지 않아요.`,
    });
  }
  const noAnswer = s ? Object.keys(s.answers).filter((k) => s.answers[k]?.length === 0) : [];
  if (noAnswer.length) {
    const keys = noAnswer.map((k) => `"${k}"`).join(", ");
    items.push({
      level: "warn",
      code: "empty_answer",
      text: `정답이 비어 있는 문제가 있어요(${keys}). 이 문제는 누가 답해도 틀렸다고 나와요.`,
      fix: `비밀 블록(application/ourkit-secrets)의 answers 에서 ${noAnswer.join(", ")} 정답이 비어 있어. 정답을 채워 줘. 정답이 따로 없는 문제(자유롭게 쓰는 답 등)라면 비밀 블록에서 빼고 ourkit.secret.check 대신 ourkit.collection 에 답을 저장하게 해 줘.`,
    });
  }
  if (usesLocalStorage(parsed.html)) {
    items.push({
      level: "warn",
      code: "local_only",
      text: "나만 보는 앱이에요. 내가 적은 내용은 나에게만 보이고, 다른 사람에게 알림도 가지 않아요.",
      fix: "localStorage 대신 window.ourkit 으로 저장해서 함께 쓰는 사람들이 서로 남긴 것을 볼 수 있게 바꿔 줘. 나만 볼 내용은 ourkit.me, 함께 볼 내용은 ourkit.collection 으로.",
    });
  }
  if (NETWORK.test(parsed.html)) {
    items.push({
      level: "warn",
      code: "network",
      text: "인터넷에서 정보를 가져오거나 보내는 부분은 동작하지 않아요.",
      fix: "fetch·XMLHttpRequest 같은 외부 요청을 빼 줘. 필요한 내용은 코드 안에 넣고, 저장은 window.ourkit 으로 해.",
    });
  }
  const hosts = blockedHosts(parsed.html);
  if (hosts.length) {
    const list = `${hosts.slice(0, 3).join(", ")}${hosts.length > 3 ? " 외" : ""}`;
    items.push({
      level: "warn",
      code: "blocked_host",
      text: `다른 사이트(${list})에서 불러오는 부분이 막혀 있어 화면이 깨질 수 있어요.`,
      fix: `${hosts.join(", ")} 에서 불러오는 부분을 빼거나, 규칙 3의 주소에서만 불러오게 바꿔 줘.`,
    });
  }
  if (!USES_OURKIT.test(parsed.html) && !usesLocalStorage(parsed.html)) {
    items.push({
      level: "info",
      code: "no_save",
      text: "기록이 남지 않는 앱 같아요. 앱을 나갔다 다시 들어오면 처음 화면으로 돌아가요.",
      fix: "앱을 나갔다 다시 들어와도 내용이 남도록 window.ourkit 으로 저장하게 바꿔 줘. 나만 볼 내용은 ourkit.me, 함께 볼 내용은 ourkit.collection 으로.",
    });
  }
  return { ok: true, items, html: parsed.html, secrets: s };
}

/** 사용 기록용 검사 결과: ok·warn·error 와 걸린 항목 이름(크기 확인 같은 ok 항목은 뺌) */
export function checkSummary(check: HtmlCheck): {
  result: "ok" | "warn" | "error";
  issues: CheckCode[];
} {
  const issues = check.items.filter((i) => i.level !== "ok").map((i) => i.code);
  const warn = check.items.some((i) => i.level === "warn");
  return { result: !check.ok ? "error" : warn ? "warn" : "ok", issues };
}

/**
 * 고치는 게 좋은 문제(warn·error)의 목록. 붙여 넣은 코드에 새 문제가 생겼는지(안내로 화면 옮기기),
 * 올리기 전에 한 번 더 물을지에 씁니다. info 는 알려 주기만 하고 귀찮게 하지 않습니다.
 */
export function checkProblems(check: HtmlCheck | null): string[] {
  return check
    ? check.items.filter((i) => i.level === "warn" || i.level === "error").map((i) => i.text)
    : [];
}

/**
 * 올리기 전 검사에서 나온 고칠 점을 AI 에게 보낼 글. 프롬프트 없이 만든 코드일 수도 있어서
 * 규칙 전체와 지금 코드를 함께 넣습니다(같은 대화가 아니어도, 다른 AI여도 됨).
 */
export function buildCheckFixPrompt(
  check: HtmlCheck,
  html: string,
): { kind: "ask" | "fix"; text: string } | null {
  // 코드가 없거나 잘렸으면 고칠 수 없으니, 같은 대화창에서 전체 코드를 다시 받는 게 먼저
  const ask = check.items.find((i) => i.ask)?.ask;
  if (ask) return { kind: "ask", text: ask };
  const fixes = check.items.flatMap((i) => (i.fix ? [i.fix] : []));
  if (!fixes.length) return null;
  const list = fixes.map((f) => `- ${f}`).join("\n");
  const what = `아래 [지금 코드]의 앱을 고쳐 줘. 앱의 모양과 기능은 그대로 두고 아래만 바꿔.\n${list}`;
  return {
    kind: "fix",
    text: `${promptFor(what)}\n\n[지금 코드]\n\`\`\`html\n${html}\n\`\`\``,
  };
}

/** 오류 고치기 문장에 넣는 오류 수 */
const FIX_ERRORS_MAX = 5;

/** 실행 중 오류를 AI 에게 보낼 문장(설계 7장). 같은 오류는 한 번만. */
export function fixRequest(errors: readonly RunError[]): string {
  const lines: string[] = [];
  for (const e of errors) {
    const line = `${e.where ? `[${e.where}] ` : ""}${e.message}`.trim();
    if (line && !lines.includes(line)) lines.push(line);
    if (lines.length >= FIX_ERRORS_MAX) break;
  }
  const body = lines.length ? lines.map((l) => `- ${l}`).join("\n") : "- (오류 내용 없음)";
  return `이 앱에서 아래 오류가 났어. 규칙은 그대로 지키고, 고친 HTML 전체를 코드 블록 하나로 다시 줘.\n오류:\n${body}`;
}

/** 지금 앱을 고쳐 달라고 할 때: 규칙 프롬프트 + 고칠 점 + 지금 코드(비밀 블록은 빠져 있음) */
export function buildEditPrompt(note: string, html: string): string {
  const what = `아래 [지금 코드]의 앱을 고쳐 줘. 비밀 블록이 없으면 새로 넣지 않아도 돼. 고칠 점: ${
    note.trim().slice(0, AI_IDEA_MAX) || "이어서 말할게."
  }`;
  return `${promptFor(what)}\n\n[지금 코드]\n\`\`\`html\n${html}\n\`\`\``;
}
