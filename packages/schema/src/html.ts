import { z } from "zod";
import { AppDetail } from "./apps";
import { HtmlSecrets } from "./engines";

/** 올릴 수 있는 HTML 한 파일의 크기(UTF-8 바이트, 비밀 블록 포함) */
export const HTML_MAX_BYTES = 1024 * 1024;
/** 앱마다 남기는 버전 수(지금 버전 + 되돌릴 수 있는 이전 버전 3개) */
export const HTML_VERSIONS_KEPT = 4;
/** 공간 하나에 저장할 수 있는 HTML 총량(압축한 크기, 모든 앱·버전 합) */
export const SPACE_HTML_MAX_BYTES = 20 * 1024 * 1024;

const SECRETS_BLOCK =
  /<script\b[^>]*\btype\s*=\s*["']?application\/ourkit-secrets["']?[^>]*>([\s\S]*?)<\/script\s*>/gi;

export type SecretsParse =
  | { ok: true; html: string; secrets: HtmlSecrets | null }
  /** message 는 사람에게 보일 쉬운 말, detail 은 AI 에게 고쳐 달라고 할 때 넣을 정확한 위치·이유 */
  | { ok: false; message: string; detail: string };

const SECRETS_PROBLEM = "정답을 숨겨 두는 부분(비밀 블록)에 문제가 있어요.";

/** zod 오류를 쉬운 말로(영어 오류 문장이 그대로 보이지 않게) */
function secretsProblem(i: z.ZodIssue | undefined): string {
  if (!i) return SECRETS_PROBLEM;
  const [part, key, field] = i.path;
  const where =
    part === "answers" && key !== undefined
      ? `"${key}" 정답`
      : part === "locked" && key !== undefined
        ? `"${key}" 잠긴 내용${field === "openAt" ? "의 열리는 날짜" : ""}`
        : "";
  const what =
    i.code === "too_big"
      ? "너무 길거나 많아요"
      : i.code === "unrecognized_keys"
        ? `규칙에 없는 항목(${i.keys.join(", ")})이 들어 있어요`
        : i.code === "invalid_string" && i.path.length === 2
          ? "이름에 띄어쓰기·한글 같은 쓸 수 없는 글자가 있어요"
          : i.code === "too_small"
            ? "비어 있어요"
            : /[가-힣]/.test(i.message)
              ? i.message
              : "모양이 규칙과 달라요";
  return `${SECRETS_PROBLEM} ${where ? `${where}: ` : ""}${what}`;
}

/**
 * 비밀 블록을 떼어 냅니다. 화면 검사(올리기 전)와 서버 저장이 같은 규칙을 씁니다.
 * secrets 가 null 이면 블록이 없었다는 뜻입니다.
 */
export function extractSecrets(source: string): SecretsParse {
  const blocks = [...source.matchAll(SECRETS_BLOCK)];
  if (blocks.length > 1) {
    return {
      ok: false,
      message: `${SECRETS_PROBLEM} 두 개 이상 들어 있어요.`,
      detail: "application/ourkit-secrets 블록이 2개 이상이야. 하나로 합쳐 줘.",
    };
  }
  const html = source.replace(SECRETS_BLOCK, "");
  // 모양이 어긋난 블록이 그대로 남아 정답이 새어 나가지 않도록 막습니다.
  if (/application\/ourkit-secrets/i.test(html)) {
    return {
      ok: false,
      message: `${SECRETS_PROBLEM} 모양을 알아볼 수 없어요.`,
      detail: "application/ourkit-secrets 블록의 <script> 여는 태그나 닫는 태그가 어긋나 있어.",
    };
  }
  const raw = blocks[0]?.[1];
  if (raw === undefined) return { ok: true, html, secrets: null };
  let json: unknown;
  try {
    json = JSON.parse(raw.trim() || "{}");
  } catch {
    return {
      ok: false,
      message: `${SECRETS_PROBLEM} 글자 모양(JSON)이 깨져 있어요.`,
      detail: "application/ourkit-secrets 블록 안이 올바른 JSON 이 아니야(따옴표·쉼표·괄호 확인).",
    };
  }
  const r = HtmlSecrets.safeParse(json);
  if (!r.success) {
    const i = r.error.issues[0];
    return {
      ok: false,
      message: secretsProblem(i),
      detail: `application/ourkit-secrets 블록의 ${i?.path.join(".") || "전체"}: ${i?.message}`,
    };
  }
  return { ok: true, html, secrets: r.data };
}

/** 우리 연결 코드 없이 브라우저 저장소를 쓰는 HTML 인지(올리기 전 안내용) */
export const usesLocalStorage = (html: string) => /\blocalStorage\b/.test(html);

/** 문자열의 UTF-8 바이트 수(DOM·Node 타입 없이 동작: 웹·앱·서버 공용) */
export function utf8Bytes(s: string) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4; // 서로게이트 쌍(이모지 등)
      i++;
    } else n += 3;
  }
  return n;
}

// ── API 입출력 ─────────────────────────────────────────────
const isoDate = z.string().datetime({ offset: true });

/** 새 HTML 올리기(덮어쓰기). version 은 마지막으로 읽은 앱 버전(동시 수정 방지). */
export const UploadHtmlInput = z
  .object({ version: z.number().int(), html: z.string().min(1).max(HTML_MAX_BYTES) })
  .strict();
export type UploadHtmlInput = z.infer<typeof UploadHtmlInput>;

export const RestoreHtmlInput = z.object({ version: z.number().int() }).strict();
export type RestoreHtmlInput = z.infer<typeof RestoreHtmlInput>;

/** 올린 결과(올리기 전 검사 문구에 씀) */
export const HtmlUploadResult = z.object({
  app: AppDetail,
  /** replaced: 새 비밀로 바꿈, kept: 블록이 없어 이전 비밀을 그대로 둠 */
  secrets: z.enum(["replaced", "kept"]),
  answerCount: z.number().int(),
  lockedCount: z.number().int(),
  usesLocalStorage: z.boolean(),
});
export type HtmlUploadResult = z.infer<typeof HtmlUploadResult>;

/** 지금 버전의 HTML(비밀 블록을 뗀 것). 만든 사람·편집자만 */
export const HtmlSource = z.object({ versionId: z.string().uuid(), html: z.string() });
export type HtmlSource = z.infer<typeof HtmlSource>;

export const HtmlVersion = z.object({
  id: z.string().uuid(),
  size: z.number().int(),
  createdAt: isoDate,
  createdBy: z.object({ userId: z.string().uuid(), name: z.string() }).nullable(),
  current: z.boolean(),
});
export const HtmlVersionList = z.object({ versions: z.array(HtmlVersion) });
export type HtmlVersionList = z.infer<typeof HtmlVersionList>;

// ── 실행(2-2) ──────────────────────────────────────────────
/** 실행 표 유효 시간. AI 앱이 location.reload() 로 다시 시작해도 되도록 이 시간 동안 여러 번 씁니다. */
export const RUN_TICKET_TTL_MS = 10 * 60 * 1000;
/** 실행 표 모양: base64url 내용 + "." + base64url 서명 */
export const RUN_TICKET_PATTERN = /^[A-Za-z0-9_-]{16,1024}\.[A-Za-z0-9_-]{43}$/;

/**
 * 실행 칸 격리(iframe sandbox 와 응답 헤더 CSP 의 sandbox 에 같은 값).
 * allow-same-origin·allow-top-navigation·allow-popups 는 넣지 않습니다.
 */
export const RUN_SANDBOX = "allow-scripts allow-forms allow-modals";

/** 부모 화면이 받는 실행 표. iframe 은 /run/h/{ticket} 을 엽니다. */
export const RunTicket = z.object({ ticket: z.string(), expiresAt: isoDate });
export type RunTicket = z.infer<typeof RunTicket>;

/**
 * 실행 표로 읽는 HTML(웹 서버가 연결 코드를 끼워 넣어 내보냄).
 * local: 표를 받은 사람 본인의 localStorage 대체품 첫 내용(설계 3.4)
 */
export const RunPayload = z.object({
  title: z.string(),
  html: z.string(),
  local: z.record(z.string()).nullable().optional(),
});
export type RunPayload = z.infer<typeof RunPayload>;

/**
 * 비밀 정답 비교용으로 다듬기: 유니코드 정규화(NFC), 모든 공백 제거, 소문자.
 * "제주 도" 와 "제주도", "Seoul" 과 "seoul" 을 같게 봅니다.
 */
export function normalizeAnswer(s: string): string {
  return s.normalize("NFC").replace(/\s+/gu, "").toLowerCase();
}

/**
 * 잠긴 내용의 openAt 을 시각으로. 시간대를 적지 않으면 한국 시간으로 봅니다
 * ("2027-05-01" → 2027-05-01 00:00 KST). 읽을 수 없으면 null.
 */
export function secretOpenAt(s: string): Date | null {
  let v = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) v = `${v}T00:00:00+09:00`;
  else if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(v)) {
    v = `${v.replace(" ", "T")}+09:00`;
  }
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t);
}
