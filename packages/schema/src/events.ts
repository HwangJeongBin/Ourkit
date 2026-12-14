import { z } from "zod";
import { SpaceKind } from "./api";
import { EngineId, NicknameMode } from "./engines";

/**
 * 사용 기록(설계 docs/usage-logging-design.md 2장).
 * 이름과 속성은 여기 정해 둔 목록으로만 받습니다. 목록에 없는 이름·속성이 붙은 기록은 서버가 버립니다.
 * 글·코드·이름 같은 내용이 섞이지 않도록 속성은 짧은 코드·숫자·구간·참거짓만 둡니다.
 */

/** 한 번에 보내는 기록 수 */
export const EVENT_BATCH_MAX = 50;
/** 기록 하나의 속성(JSON) 최대 크기 */
export const EVENT_PROPS_MAX_BYTES = 1024;
/** 보관 기간(결정 2026-12-11) */
export const EVENT_RETENTION_DAYS = 90;
/** 기록이 생긴 뒤 보내기까지 늦어도 되는 시간. 이보다 오래된 것은 시각을 이 값으로 자릅니다. */
export const EVENT_MAX_AGO_MS = 24 * 60 * 60 * 1000;

/** 짧은 코드(화면 이름, 검사 항목, 오류 코드 등). 소문자·숫자·_·- 만. */
const Code = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const Ms = z.number().int().min(0).max(EVENT_MAX_AGO_MS);
const Count = z.number().int().min(0).max(1000);
const Codes = z.array(Code).max(20);

/** 오류 서명: errorSig()로 만든 80자 이하 글. 서버에서도 한 번 더 errorSig()를 거칩니다. */
const Sig = z.string().max(120);

/** 글·코드 크기 구간. 정확한 길이는 남기지 않습니다. */
export const SizeBucket = z.enum(["0", "1-49", "50-199", "200-999", "1k-9k", "10k-99k", "100k+"]);
export type SizeBucket = z.infer<typeof SizeBucket>;

export function sizeBucket(n: number): SizeBucket {
  if (n <= 0) return "0";
  if (n < 50) return "1-49";
  if (n < 200) return "50-199";
  if (n < 1000) return "200-999";
  if (n < 10_000) return "1k-9k";
  if (n < 100_000) return "10k-99k";
  return "100k+";
}

/**
 * 오류 메시지를 같은 오류끼리 묶을 수 있는 서명으로 바꿉니다.
 * 따옴표·백틱 안 글자와 숫자를 지우고(사용자 글이 섞여도 남지 않게) 앞 80자만 남깁니다.
 */
export function errorSig(message: string): string {
  return message
    .replace(/(["'`])(?:\\.|(?!\1)[^\\\n])*\1/g, "$1…$1")
    .replace(/https?:\/\/\S+/g, "<url>")
    .replace(/\d+/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
}

const ev = <N extends string, P extends z.ZodRawShape>(name: N, props: P) =>
  z.object({ name: z.literal(name), props: z.object(props).strict() });

const Platform = z.enum(["web", "android", "ios"]);

/** 정해 둔 기록 목록 */
export const TrackedEvent = z.discriminatedUnion("name", [
  // 공통
  ev("screen_view", { screen: Code, from: Code.optional() }),
  ev("screen_leave", { screen: Code, ms: Ms, how: z.enum(["nav", "close", "hidden"]) }),
  ev("api_fail", {
    /** 경로 틀(`/apps/:id/data`). 실제 id 는 넣지 않습니다. */
    route: z.string().regex(/^\/[a-z0-9/:_-]{0,79}$/),
    status: z.number().int().min(0).max(599),
    code: Code.optional(),
    network: z.boolean(),
  }),
  ev("client_error", { where: Code, kind: Code, sig: Sig.optional() }),
  // 처음 쓰는 흐름
  ev("login_start", { provider: Code }),
  ev("login_fail", { provider: Code, reason: Code }),
  ev("space_create_start", {}),
  /** 공간이 없는 사람이 홈 '누구와 쓸까요?'에서 고름(첫 공간이 바로 생김) */
  ev("onboarding_pick", { kind: SpaceKind }),
  ev("invite_copy", { via: z.enum(["copy", "kakao", "share"]) }),
  ev("invite_share", { via: z.enum(["copy", "kakao", "share"]) }),
  ev("invite_open", { logged_in: z.boolean() }),
  // AI로 만들기
  ev("make_step", { step: z.number().int().min(1).max(4) }),
  ev("make_prompt_copy", { idea_len: SizeBucket, ok: z.boolean() }),
  ev("make_ai_open", { ai: z.enum(["chatgpt", "claude", "other"]) }),
  ev("make_return", { away_ms: Ms }),
  ev("make_paste", { size: SizeBucket, how: z.enum(["button", "manual", "file"]) }),
  ev("make_check", { result: z.enum(["ok", "warn", "error"]), issues: Codes }),
  ev("make_preview_error", {
    kind: z.enum(["error", "resource", "rejection", "blocked"]),
    sig: Sig,
  }),
  ev("make_fix_copy", { issues: Codes, round: Count }),
  ev("make_upload", { ok: z.boolean(), code: Code.optional(), rounds: Count, total_ms: Ms }),
  ev("make_exit", {
    last_step: z.number().int().min(1).max(4),
    last_issues: Codes,
    last_error_sig: Sig.optional(),
    ms: Ms,
    had_code: z.boolean(),
  }),
  // 올리지 않고 나간 사람이 다시 왔을 때 "지난번엔 어디서 막혔나요?"(설계 7장). skip: 닫기
  // browsing 은 예전 선택지(앱을 아직 새로 받지 않은 사람이 보낼 수 있어 받기만 함)
  ev("make_exit_reason", {
    reason: z.enum([
      "idea_hard",
      "ai_hard",
      "no_code",
      "copy_hard",
      "error_stuck",
      "not_wanted",
      "too_long",
      "later",
      "browsing",
      "skip",
    ]),
  }),
  // Ourkit에 오류 알리기(설계 7장·12장). 보낸 내용은 기록에 넣지 않고 어디서 보냈는지만
  ev("error_report", {
    where: z.enum(["check", "preview", "upload", "repeat", "ask"]),
    ok: z.boolean(),
    // ask 에서 고른 종류
    category: z.enum(["request", "run", "flow", "other"]).optional(),
  }),
  // 고치기를 여러 번 한 뒤 "코드를 보내 주시면 볼게요"를 보여 줌·답함
  ev("error_report_ask", { action: z.enum(["shown", "send", "later"]) }),
  // 템플릿·앱 사용
  ev("tpl_list_view", { category: Code }),
  ev("tpl_open", {}),
  ev("tpl_create", {}),
  // 스토어(결정 2026-12-14): 분류를 볼 때, 가져오기를 누를 때(어디로 넣었는지)
  ev("store_view", { category: Code }),
  ev("store_import", { to: z.enum(["space", "new_space", "login"]) }),
  ev("app_open", { engine: EngineId, via: z.enum(["space", "link", "push"]), load_ms: Ms }),
  ev("app_run_error", { kind: Code, sig: Sig }),
  ev("sdk_fail", { method: z.string().regex(/^[a-z][a-zA-Z.]{0,39}$/), code: Code }),
  // 링크 참여·알림
  ev("link_open", { nickname_mode: NicknameMode }),
  ev("link_join", { nickname_mode: NicknameMode }),
  ev("link_signup_click", {}),
  ev("push_prompt", { action: z.enum(["on", "later", "deny"]) }),
  ev("push_open", { kind: Code }),
]);
export type TrackedEvent = z.infer<typeof TrackedEvent>;
export type TrackedEventName = TrackedEvent["name"];

/** 템플릿 id, 또는 직접 만든 앱이면 "user" */
export const EventTemplate = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,39}$/);

/** 보낼 때 기록마다 붙는 것. 이름·속성 검사는 TrackedEvent 로 따로 합니다(하나가 틀려도 나머지는 받으려고). */
export const EventEnvelope = z.object({
  name: z.string().max(40),
  props: z.record(z.unknown()).default({}),
  /** 기록이 생기고 보내기까지 지난 시간(ms). 시각은 서버 시계로 정합니다. */
  ago: z.number().int().min(0).default(0),
  spaceKind: SpaceKind.optional(),
  template: EventTemplate.optional(),
});
export type EventEnvelope = z.input<typeof EventEnvelope>;

export const EventBatch = z.object({
  /** 화면을 연 한 번마다 새로 만드는 무작위 값 */
  visitId: z.string().regex(/^[A-Za-z0-9_-]{8,32}$/),
  platform: Platform,
  appVer: z.string().regex(/^[0-9A-Za-z.+_-]{1,20}$/),
  events: z.array(z.unknown()).min(1).max(EVENT_BATCH_MAX),
});
export type EventBatch = z.input<typeof EventBatch>;

export const EventBatchResult = z.object({ accepted: z.number().int(), dropped: z.number().int() });
export type EventBatchResult = z.infer<typeof EventBatchResult>;
