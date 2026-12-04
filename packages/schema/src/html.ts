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
  | { ok: false; message: string };

/**
 * 비밀 블록을 떼어 냅니다. 화면 검사(올리기 전)와 서버 저장이 같은 규칙을 씁니다.
 * secrets 가 null 이면 블록이 없었다는 뜻입니다.
 */
export function extractSecrets(source: string): SecretsParse {
  const blocks = [...source.matchAll(SECRETS_BLOCK)];
  if (blocks.length > 1) return { ok: false, message: "비밀 블록은 하나만 넣을 수 있어요." };
  const html = source.replace(SECRETS_BLOCK, "");
  // 모양이 어긋난 블록이 그대로 남아 정답이 새어 나가지 않도록 막습니다.
  if (/application\/ourkit-secrets/i.test(html)) {
    return { ok: false, message: "비밀 블록 모양을 알아볼 수 없어요. 블록을 다시 확인해 주세요." };
  }
  const raw = blocks[0]?.[1];
  if (raw === undefined) return { ok: true, html, secrets: null };
  let json: unknown;
  try {
    json = JSON.parse(raw.trim() || "{}");
  } catch {
    return { ok: false, message: "비밀 블록이 JSON 형식이 아니에요." };
  }
  const r = HtmlSecrets.safeParse(json);
  if (!r.success) {
    const i = r.error.issues[0];
    return { ok: false, message: `비밀 블록: ${i?.path.join(".")} ${i?.message}` };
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
