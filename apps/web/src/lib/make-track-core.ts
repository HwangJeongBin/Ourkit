import {
  EVENT_MAX_AGO_MS,
  type SizeBucket,
  type SpaceKind,
  type TrackedEvent,
  errorSig,
} from "@ourkit/schema";

/**
 * 'AI로 만들기' 한 번의 사용 기록(설계 docs/usage-logging-design.md 2장 make_*, 7장).
 * 브라우저에 기대지 않는 부분만 두어 테스트합니다.
 *
 * 올리지 않고 나간 것(make_exit)을 놓치지 않으려고:
 * - 다른 화면으로 가거나 페이지를 닫으면 바로 남기고 keepalive 로 보냄
 * - 화면이 숨겨지면(AI 앱에 감) 지금 상태를 저장해 둠. 돌아오면 지움.
 *   휴대폰이 숨긴 탭을 닫아 버려 아무것도 못 보내도, 다음에 앱을 열 때 저장해 둔 것으로 남김.
 * - 숨긴 사이 휴대폰이 탭을 새로 불러온 것(AI에 다녀옴)이면 30분 안에 같은 공간으로 돌아온 것으로 보고 이어 감.
 */

export type MakeStep = 1 | 2 | 3 | 4;

/** 숨긴 채 저장해 둔 상태로 이어 가는 시간. 넘으면 그때 나간 것으로 봅니다. */
export const RESUME_MS = 30 * 60 * 1000;
/** "지난번엔 어디서 막혔나요?"를 다시 묻기까지 기다리는 시간 */
export const ASK_GAP_MS = 7 * 24 * 60 * 60 * 1000;
/** 한 번에 남기는 미리보기 오류 수(같은 오류는 한 번) */
export const PREVIEW_ERRORS_MAX = 5;
/** 고쳐 달라는 글을 이만큼 복사하면 "코드를 보내 주시면 저희가 볼게요"를 묻습니다(설계 7장). */
export const REPORT_ASK_ROUND = 3;

export const PENDING_KEY = "ourkit.make.pending";
export const ASK_KEY = "ourkit.make.ask";
export const ASKED_KEY = "ourkit.make.asked";

export type ExitReason = Extract<TrackedEvent, { name: "make_exit_reason" }>["props"]["reason"];
type PreviewKind = Extract<TrackedEvent, { name: "make_preview_error" }>["props"]["kind"];
export type ReportWhere = Extract<TrackedEvent, { name: "error_report" }>["props"]["where"];
export type ReportCategory = NonNullable<
  Extract<TrackedEvent, { name: "error_report" }>["props"]["category"]
>;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface MakeDeps {
  /** agoMs: 지난 방문에 있었던 일을 지금 남길 때 그만큼 앞선 시각으로 */
  track: (ev: TrackedEvent, kind: SpaceKind | undefined, agoMs?: number) => void;
  /** 페이지가 닫혀도 가도록 바로 보내기 */
  flush: () => void;
  /** 벽시계(Date.now). 다음 방문까지 이어지는 시간이라 performance.now 를 쓰지 않습니다. */
  now: () => number;
  store: KeyValueStore | null;
}

/** 저장해 두는 진행 상태(글·코드는 넣지 않음) */
interface Snapshot {
  space: string;
  kind?: SpaceKind;
  startedAt: number;
  savedAt: number;
  step: MakeStep;
  maxStep: number;
  issues: string[];
  checkKey: string;
  errorSig?: string;
  rounds: number;
  hadCode: boolean;
  /** 이번 만들기에서 코드를 보내 달라고 이미 물었는지 */
  reportAsked?: boolean;
}

const cap = (ms: number) => Math.min(EVENT_MAX_AGO_MS, Math.max(0, Math.round(ms)));

function read(store: KeyValueStore | null, key: string): string | null {
  try {
    return store?.getItem(key) ?? null;
  } catch {
    return null;
  }
}
function write(store: KeyValueStore | null, key: string, value: string | null) {
  try {
    if (value === null) store?.removeItem(key);
    else store?.setItem(key, value);
  } catch {
    // 저장 공간이 막혀 있어도 기록만 조금 덜 남을 뿐
  }
}

function readPending(store: KeyValueStore | null): Snapshot | null {
  try {
    const v = JSON.parse(read(store, PENDING_KEY) ?? "null") as Snapshot | null;
    return v && typeof v.space === "string" && typeof v.savedAt === "number" ? v : null;
  } catch {
    return null;
  }
}

function exitEvent(s: Snapshot): TrackedEvent {
  return {
    name: "make_exit",
    props: {
      last_step: s.step,
      last_issues: s.issues.slice(0, 20),
      ...(s.errorSig && { last_error_sig: s.errorSig }),
      ms: cap(s.savedAt - s.startedAt),
      had_code: s.hadCode,
    },
  };
}

/** 지난 방문에 나간 것을 남기고, 다음에 'AI로 만들기'에 오면 이유를 묻도록 표시 */
function sendStaleExit(deps: MakeDeps, s: Snapshot) {
  write(deps.store, PENDING_KEY, null);
  deps.track(exitEvent(s), s.kind, cap(deps.now() - s.savedAt));
  write(deps.store, ASK_KEY, "1");
}

/**
 * 앱을 열 때: 숨긴 채 끝나 버린 지난 만들기(30분 지남)를 나간 것으로 남깁니다.
 * 30분 안이면 'AI로 만들기'로 돌아올 수 있어 그대로 둡니다(돌아오면 이어 감).
 */
export function sendStaleMakeExit(deps: MakeDeps) {
  const p = readPending(deps.store);
  if (p && deps.now() - p.savedAt >= RESUME_MS) sendStaleExit(deps, p);
}

export function createMakeSession(deps: MakeDeps, space: string, kind?: SpaceKind) {
  const now = deps.now();
  let s: Snapshot = {
    space,
    kind,
    startedAt: now,
    savedAt: now,
    step: 1,
    maxStep: 0,
    issues: [],
    checkKey: "",
    rounds: 0,
    hadCode: false,
  };
  const p = readPending(deps.store);
  if (p) {
    if (p.space === space && now - p.savedAt < RESUME_MS) {
      // AI에 다녀오는 사이 탭이 새로 불러와짐: 같은 만들기로 이어 감
      write(deps.store, PENDING_KEY, null);
      s = { ...p, kind: kind ?? p.kind };
    } else {
      sendStaleExit(deps, p);
    }
  }

  let awayAt: number | null = null;
  let done = false;
  let left = false;
  const seenErrors = new Set<string>();
  const t = (ev: TrackedEvent) => {
    if (!left) deps.track(ev, s.kind);
  };
  const save = () => {
    if (done || left) return;
    s.savedAt = deps.now();
    write(deps.store, PENDING_KEY, JSON.stringify(s));
  };

  const session = {
    /** 지금 하고 있는 단계. 처음 닿은 단계만 make_step 으로 남깁니다. */
    step(step: MakeStep) {
      s.step = step;
      if (step > s.maxStep) {
        s.maxStep = step;
        t({ name: "make_step", props: { step } });
      }
    },
    hasCode(has: boolean) {
      if (has) s.hadCode = true;
    },
    promptCopy(ideaLen: SizeBucket, ok: boolean) {
      t({ name: "make_prompt_copy", props: { idea_len: ideaLen, ok } });
    },
    aiOpen(name: string) {
      const ai = /chatgpt/i.test(name) ? "chatgpt" : /claude/i.test(name) ? "claude" : "other";
      t({ name: "make_ai_open", props: { ai } });
      awayAt = deps.now();
    },
    /** 화면이 숨겨짐(AI 앱으로 감 등): 지금 상태를 저장 */
    hidden() {
      save();
    },
    /** 다시 보임: 저장해 둔 것을 지우고, AI에 다녀온 시간을 남김 */
    visible() {
      if (done || left) return;
      write(deps.store, PENDING_KEY, null);
      if (awayAt !== null) {
        t({ name: "make_return", props: { away_ms: cap(deps.now() - awayAt) } });
        awayAt = null;
      }
    },
    paste(size: SizeBucket, how: "button" | "manual" | "file") {
      t({ name: "make_paste", props: { size, how } });
    },
    /** 검사 결과. 결과가 바뀔 때만 남깁니다(글자를 하나 고칠 때마다 남기지 않게). */
    check(result: "ok" | "warn" | "error", issues: string[]) {
      const key = `${result}:${issues.join(",")}`;
      s.issues = issues;
      if (key === s.checkKey) return;
      s.checkKey = key;
      t({ name: "make_check", props: { result, issues: issues.slice(0, 20) } });
    },
    previewError(kind: string, message: string) {
      // console 메시지는 오류가 아닐 때가 많아 남기지 않음
      if (!["error", "resource", "rejection", "blocked"].includes(kind)) return;
      const sig = errorSig(message);
      s.errorSig = sig;
      if (seenErrors.has(sig) || seenErrors.size >= PREVIEW_ERRORS_MAX) return;
      seenErrors.add(sig);
      t({ name: "make_preview_error", props: { kind: kind as PreviewKind, sig } });
    },
    /**
     * "고쳐 달라는 글" 복사(몇 번째인지 함께). 세 번째부터 한 번만 true:
     * 화면이 "잘 안 되나요? 코드를 보내 주시면 저희가 볼게요"를 묻습니다.
     */
    fixCopy(issues: string[] = s.issues): boolean {
      s.rounds += 1;
      t({ name: "make_fix_copy", props: { issues: issues.slice(0, 20), round: s.rounds } });
      if (s.rounds < REPORT_ASK_ROUND || s.reportAsked) return false;
      s.reportAsked = true;
      t({ name: "error_report_ask", props: { action: "shown" } });
      return true;
    },
    /** 코드를 보내 달라는 물음에 답함 */
    reportAsk(action: "send" | "later") {
      t({ name: "error_report_ask", props: { action } });
    },
    /** "Ourkit에 이 오류 알리기"를 보냄(성공 여부) */
    reported(where: ReportWhere, ok: boolean, category?: ReportCategory) {
      t({ name: "error_report", props: { where, ok, ...(category && { category }) } });
    },
    /** 지금까지 고쳐 달라는 글을 복사한 횟수 */
    get rounds() {
      return s.rounds;
    },
    upload(ok: boolean, code?: string) {
      const valid = code && /^[a-z][a-z0-9_-]{0,39}$/.test(code) ? code : undefined;
      t({
        name: "make_upload",
        props: {
          ok,
          ...(valid && { code: valid }),
          rounds: s.rounds,
          total_ms: cap(deps.now() - s.startedAt),
        },
      });
      if (ok) {
        done = true;
        write(deps.store, PENDING_KEY, null);
        write(deps.store, ASK_KEY, null);
      }
    },
    /** 화면을 떠남(다른 화면·뒤로·페이지 닫음): 올리지 않았으면 make_exit 을 남기고 바로 보냄 */
    leave() {
      if (done || left) return;
      s.savedAt = deps.now();
      t(exitEvent(s));
      left = true;
      write(deps.store, PENDING_KEY, null);
      write(deps.store, ASK_KEY, "1");
      deps.flush();
    },
    get left() {
      return left || done;
    },
  };
  return session;
}

export type MakeSession = ReturnType<typeof createMakeSession>;

/**
 * 올리지 않고 나간 적이 있으면 "지난번엔 어디서 막혔나요?"를 물을지. 7일에 한 번만 묻고,
 * 묻지 않기로 하면 표시를 지워 나중에 뜬금없이 묻지 않게 합니다.
 */
export function shouldAskExitReason(deps: Pick<MakeDeps, "now" | "store">): boolean {
  if (read(deps.store, ASK_KEY) !== "1") return false;
  const last = Number(read(deps.store, ASKED_KEY) ?? 0);
  if (last && deps.now() - last < ASK_GAP_MS) {
    write(deps.store, ASK_KEY, null);
    return false;
  }
  return true;
}

export function answerExitReason(deps: MakeDeps, reason: ExitReason, kind?: SpaceKind) {
  deps.track({ name: "make_exit_reason", props: { reason } }, kind);
  write(deps.store, ASK_KEY, null);
  write(deps.store, ASKED_KEY, String(deps.now()));
}
