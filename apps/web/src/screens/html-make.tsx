import { OurkitApiError } from "@ourkit/client";
import {
  APP_TITLE_MAX,
  AppTheme,
  type ErrorReportCategory,
  type ErrorReportInput,
  type ErrorReportStep,
  type SpaceKind,
  isGroupSpace,
  sizeBucket,
} from "@ourkit/schema";
import { ArrowSquareOut, Check, CheckCircle, Copy, Eye, X } from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import { AppIconPicker, guessAppIcon } from "../engines/app-icon-picker";
import {
  AiLoginNote,
  CheckList,
  HtmlSourceField,
  UploadWarnDialog,
  scrollToFixGuide,
} from "../engines/html/code-input";
import {
  AI_IDEA_MAX,
  ASK_CUT_CODE,
  ASK_WHOLE_CODE,
  aiLinksFor,
  buildPrompt,
  checkHtml,
  checkProblems,
  checkSummary,
  cleanPasted,
  guessTitle,
} from "../engines/html/make";
import type { RunError } from "../engines/html/messages";
import { PreviewSheet } from "../engines/html/preview";
import { AskReport, ReportErrorButton, toReportErrors } from "../engines/html/report-error";
import { useAgeGroup } from "../lib/age";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { useExitReasonAsk, useMakeSession } from "../lib/make-track";
import type { ExitReason, ReportWhere } from "../lib/make-track-core";
import { copyText } from "../lib/share";
import { CLIENT } from "../lib/track";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input, Label, Textarea } from "../ui/input";
import { BottomBar, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

/** 사용 기록의 단계 번호 → 신고에 싣는 단계 이름 */
const STEP_NAME: Record<1 | 2 | 3 | 4, ErrorReportStep> = {
  1: "idea",
  2: "ai",
  3: "code",
  4: "upload",
};

interface Draft {
  idea: string;
  code: string;
  title: string;
  /** 지금 설명으로 부탁 글을 복사했는지(설명을 바꾸면 다시 복사해야 함) */
  copied: boolean;
  /** AI 를 열러 갔는지 */
  opened: boolean;
  /** 고른 아이콘(이모지·색). 안 골랐으면 null → 이름·설명으로 고른 아이콘 */
  theme: AppTheme | null;
}
const EMPTY: Draft = { idea: "", code: "", title: "", copied: false, opened: false, theme: null };

/**
 * AI 앱에 다녀오는 사이 휴대폰이 탭을 닫거나 새로 불러와도 적은 내용과 진행 단계가 남도록(localStorage).
 * 예전에 이 탭에만 저장하던 것(sessionStorage)도 읽어 옵니다.
 */
function loadDraft(key: string): Draft {
  try {
    const raw = localStorage.getItem(key) ?? sessionStorage.getItem(key);
    const v = JSON.parse(raw ?? "null") as Partial<Draft> | null;
    return {
      idea: v?.idea ?? "",
      code: v?.code ?? "",
      title: v?.title ?? "",
      copied: v?.copied === true,
      opened: v?.opened === true,
      theme: AppTheme.safeParse(v?.theme).data ?? null,
    };
  } catch {
    return EMPTY;
  }
}

const scrollToStep = (id: string) =>
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/**
 * AI로 만들기(설계 2장). 비개발자가 "무엇을 누르고 어디로 가야 하는지" 헤매지 않도록 단계를 나눕니다(2-8 검증).
 * ① 무엇을 만들지 적고 부탁 글 복사(복사됐다는 창) → ② AI 열기와 그곳에서 할 일 → ③ 받은 코드 넣기·검사
 * → ④ 이름·아이콘 정하고 올리기. 올리기 전에는 서버에 아무것도 보내지 않습니다.
 */
/** 공간 종류는 사용 기록에만 씁니다. 공개 공간에서 올린 앱은 링크가 켜진 채 만들어집니다(4-4). */
export function HtmlMakeScreen(props: { spaceId: string; myName: string }) {
  const [kind, setKind] = useState<SpaceKind | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.spaces
      .get(props.spaceId)
      .then((s) => setKind(s.kind))
      .catch((e) => setErr(errorText(e)));
  }, [props.spaceId]);
  if (err) {
    return (
      <Page>
        <TopBar back={`/s/${props.spaceId}`} title="AI로 만들기" />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!kind) return <Loading />;
  return <HtmlMakeForm {...props} kind={kind} />;
}

function HtmlMakeForm(props: { spaceId: string; myName: string; kind: SpaceKind }) {
  const toast = useToast();
  const aiLinks = aiLinksFor(useAgeGroup());
  const log = useMakeSession(props.spaceId, props.kind);
  const storeKey = `ourkit:ai-draft:${props.spaceId}`;
  const [draft, setDraft] = useState<Draft>(() => loadDraft(storeKey));
  const [dialog, setDialog] = useState<"done" | "failed" | null>(null);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  /** 고칠 점이 남은 채로 올리려 할 때 묻는 창에 보여 줄 문제 */
  const [warn, setWarn] = useState<string[] | null>(null);
  /** 올리기에 실패한 이유(오류 알리기에 함께 보냄) */
  const [failCode, setFailCode] = useState<string | null>(null);
  /** 세 번째로 고쳐 달라는 글을 복사하면 코드를 보내 달라고 묻기 */
  const [askReport, setAskReport] = useState(false);
  /** 미리보기에서 마지막으로 본 실행 오류(묻기 카드로 보낼 때 함께) */
  const runErrors = useRef<RunError[]>([]);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(draft));
    } catch {
      // 저장 공간이 없거나 막혀 있어도 화면은 그대로 씁니다.
    }
  }, [draft, storeKey]);

  // AI 앱에 갔다가 돌아오면 다음 할 일(코드 붙여 넣기)로 데려갑니다.
  const away = useRef(false);
  const hasCode = useRef(false);
  hasCode.current = draft.code.trim().length > 0;
  useEffect(() => {
    const back = () => {
      if (document.visibilityState !== "visible" || !away.current) return;
      away.current = false;
      if (hasCode.current) return;
      toast("돌아오셨네요. AI가 준 코드를 ③에 붙여 넣어 주세요");
      scrollToStep("step-code");
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, [toast]);

  const source = useMemo(() => cleanPasted(draft.code), [draft.code]);
  const check = useMemo(() => (source ? checkHtml(source) : null), [source]);
  // 제목을 직접 적지 않았으면 HTML 의 <title> 이나 한 줄 설명을 씁니다.
  const title = (draft.title || guessTitle(source) || draft.idea.slice(0, APP_TITLE_MAX)).trim();
  const canUpload = !!check?.ok && title.length > 0 && !busy;
  const icon = draft.theme ?? guessAppIcon(`${title} ${draft.idea}`);
  const ask = buildPrompt(draft.idea);

  // 사용 기록: 지금 단계(① 적기 ② AI 열기 ③ 코드 넣기 ④ 올리기), 코드가 있었는지, 검사 결과
  const hasSource = source.length > 0;
  const step = check?.ok ? 4 : draft.opened || hasSource ? 3 : draft.copied ? 2 : 1;
  useEffect(() => log.step(step), [log, step]);
  useEffect(() => log.hasCode(hasSource), [log, hasSource]);
  useEffect(() => {
    if (!check) return;
    const { result, issues } = checkSummary(check);
    log.check(result, issues);
  }, [log, check]);

  const fixCopied = (issues?: string[]) => {
    if (log.fixCopy(issues)) setAskReport(true);
  };

  /**
   * Ourkit에 이 오류 알리기: 지금 단계·코드·검사 결과와 함께 보냄. 실패하면 던져서 버튼이 알려 줌.
   * ask("잘 안 되나요?")는 코드를 넣기 전에도 보낼 수 있어서 코드가 없으면 빼고 보냄.
   */
  const report = async (where: ReportWhere, extra: Partial<ErrorReportInput> = {}) => {
    const html = source || draft.code;
    const at: ErrorReportStep = preview ? "preview" : STEP_NAME[step];
    try {
      const { id } = await api.errorReports.send({
        where,
        step: at,
        spaceId: props.spaceId,
        issues: check ? checkSummary(check).issues : [],
        errors: toReportErrors(runErrors.current),
        ...(draft.idea.trim() && { idea: draft.idea.trim() }),
        ...(html.trim() && { html }),
        ...CLIENT,
        ...extra,
      });
      log.reported(where, true, extra.category);
      return id;
    } catch (e) {
      log.reported(where, false, extra.category);
      throw e;
    }
  };
  const anyTimeReport = {
    onSend: (category: ErrorReportCategory) => report("ask", { category }),
    onComment: (id: string, text: string) => api.errorReports.comment(id, text).then(() => {}),
  };

  const copyAsk = async () => {
    const ok = await copyText(ask);
    log.promptCopy(sizeBucket(draft.idea.trim().length), ok);
    if (ok) set({ copied: true });
    setDialog(ok ? "done" : "failed");
  };

  const openAi = (name: string) => {
    log.aiOpen(name);
    away.current = true;
    // 복사를 건너뛰고 바로 열어도, 붙여 넣을 글이 준비돼 있게
    if (!draft.copied) {
      void copyText(ask).then((ok) => {
        if (ok) {
          set({ copied: true });
          toast("부탁 글도 함께 복사했어요");
        }
      });
    }
    set({ opened: true });
  };

  /** force: 고칠 점이 있다고 알린 뒤 "그래도 올리기"를 골랐을 때 */
  const upload = async (force = false) => {
    if (busy) return;
    // 버튼을 꺼 두기만 하면 왜 안 되는지 모름: 무엇을 하면 되는지 있는 곳으로 데려갑니다.
    if (!check) {
      toast("AI가 준 코드를 먼저 붙여 넣어 주세요");
      scrollToStep("step-code");
      document.getElementById("ai-code")?.focus();
      return;
    }
    if (!check.ok) {
      toast("아직 올릴 수 없어요. 안내대로 코드를 고쳐 주세요");
      setPreview(false);
      setTimeout(scrollToFixGuide, 50);
      return;
    }
    if (!canUpload) {
      toast("앱 이름을 적어 주세요");
      document.getElementById("ai-title")?.focus();
      return;
    }
    const problems = checkProblems(check);
    if (!force && problems.length) {
      setWarn(problems);
      return;
    }
    setBusy(true);
    setErr(null);
    setFailCode(null);
    try {
      const app = await api.apps.create(props.spaceId, {
        engine: "html",
        title,
        html: source,
        config: { theme: icon },
      });
      log.upload(true);
      try {
        localStorage.removeItem(storeKey);
        sessionStorage.removeItem(storeKey);
      } catch {}
      toast("공간에 올렸어요");
      navigate(`/a/${app.id}`, { replace: true });
    } catch (e) {
      const code = e instanceof OurkitApiError ? e.code : "unknown";
      log.upload(false, code);
      setFailCode(code);
      setPreview(false);
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page>
      <TopBar back={`/s/${props.spaceId}/new`} title="AI로 만들기" />
      <ExitReasonAsk kind={props.kind} />

      <Step n={1} id="step-idea" title="어떤 앱을 만들지 적기" done={draft.copied}>
        <div>
          <Label htmlFor="ai-idea" className="sr-only">
            어떤 앱을 만들까요?
          </Label>
          <Textarea
            id="ai-idea"
            value={draft.idea}
            maxLength={AI_IDEA_MAX}
            onChange={(e) => set({ idea: e.target.value, copied: false })}
            placeholder="예: 우리 가족 저녁 메뉴 투표 앱 (비워 두면 AI가 물어봐요)"
            rows={2}
            autoGrow
            className="min-h-0"
          />
        </div>
        <Button
          className="w-full"
          variant={draft.copied ? "secondary" : "default"}
          onClick={copyAsk}
        >
          {draft.copied ? (
            <>
              <CheckCircle size={18} weight="fill" className="text-emerald-600" /> 복사했어요 · 다시
              복사
            </>
          ) : (
            <>
              <Copy size={18} /> AI에게 보낼 부탁 글 복사
            </>
          )}
        </Button>
      </Step>

      <Step n={2} id="step-ai" title="AI를 열고 부탁하기" done={draft.opened}>
        {!draft.copied && (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            먼저 ①에서 부탁 글을 복사해 주세요.
          </p>
        )}
        <div className={cn("grid gap-2", aiLinks.length > 1 && "grid-cols-2")}>
          {aiLinks.map((l) => (
            <Button key={l.name} variant={draft.copied ? "default" : "secondary"} asChild>
              <a
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => openAi(l.name)}
              >
                {l.name} 열기 <ArrowSquareOut size={16} />
              </a>
            </Button>
          ))}
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm" aria-label="AI가 열리면 이렇게 해요">
          <li>입력창에 붙여 넣고 보내요.</li>
          <li>코드가 다 나오면(1~2분) 코드 상자의 '복사'를 눌러요.</li>
          <li>이 화면으로 돌아와요.</li>
        </ol>
        <AiLoginNote compact />
        <AiTroubles />
      </Step>

      <Step n={3} id="step-code" title="AI가 준 코드 넣기" done={!!check?.ok}>
        <HtmlSourceField
          id="ai-code"
          value={draft.code}
          onChange={(code) => {
            setErr(null);
            setFailCode(null);
            set({ code });
          }}
          onError={setErr}
          pasteFirst={draft.opened}
          onPasted={(how, n) => log.paste(sizeBucket(n), how)}
        />
        {check && (
          <CheckList
            check={check}
            source={source}
            onFixCopy={() => fixCopied()}
            onReport={() => report("check").then(() => {})}
          />
        )}
        {askReport && source && (
          <ReportAsk
            onSend={() => report("repeat").then(() => {})}
            onAnswer={(a) => log.reportAsk(a)}
            onClose={() => setAskReport(false)}
          />
        )}
      </Step>

      {check?.ok && (
        <Step n={4} id="step-upload" title="이름·아이콘 정하고 올리기" done={false}>
          <div>
            <Label htmlFor="ai-title">앱 이름</Label>
            <Input
              id="ai-title"
              value={draft.title}
              maxLength={APP_TITLE_MAX}
              placeholder={title || "앱 이름"}
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <AppIconPicker value={icon} onChange={(theme) => set({ theme })} />
          <Button variant="secondary" className="w-full" onClick={() => setPreview(true)}>
            <Eye size={18} /> 미리보기
          </Button>
        </Step>
      )}

      {err && (
        <div className="mt-3 space-y-2">
          <ErrorNote>{err}</ErrorNote>
          {failCode && (
            <ReportErrorButton
              key={failCode}
              onReport={() => report("upload", { uploadCode: failCode }).then(() => {})}
            />
          )}
        </div>
      )}

      {/* 오류가 안 보여도 언제든: 종류만 고르면 바로 보냄 */}
      <AskReport {...anyTimeReport} />

      {/* 코드를 넣기 전에는 올릴 것이 없어서 숨김(아래에 떠서 ①·② 내용을 가리지 않게) */}
      {!preview && draft.code.trim() && (
        <BottomBar>
          <Button
            size="lg"
            onClick={() => upload()}
            disabled={busy}
            className={cn(!canUpload && "opacity-60")}
          >
            공간에 올리기
          </Button>
        </BottomBar>
      )}

      {preview && check?.html != null && (
        <PreviewSheet
          html={check.html}
          secrets={check.secrets}
          title={title || "미리보기"}
          me={props.myName}
          onClose={() => setPreview(false)}
          onRunError={(e) => {
            log.previewError(e.kind, e.message);
            runErrors.current = [...runErrors.current, e].slice(-10);
          }}
          onFixCopy={() => fixCopied(["run_error"])}
          onReport={(errors) =>
            report("preview", { errors: toReportErrors(errors) }).then(() => {})
          }
          headerExtra={<AskReport compact {...anyTimeReport} />}
        >
          <Button size="lg" onClick={() => upload()} disabled={!canUpload}>
            공간에 올리기
          </Button>
        </PreviewSheet>
      )}

      <UploadWarnDialog
        problems={warn}
        uploadLabel="그래도 올리기"
        onFix={() => {
          setWarn(null);
          setPreview(false);
          setTimeout(scrollToFixGuide, 50);
        }}
        onUpload={() => {
          setWarn(null);
          void upload(true);
        }}
        onClose={() => setWarn(null)}
      />

      <CopiedDialog
        state={dialog}
        text={ask}
        onNext={() => {
          set({ copied: true });
          setDialog(null);
          setTimeout(() => scrollToStep("step-ai"), 50);
        }}
        onClose={() => setDialog(null)}
      />
    </Page>
  );
}

/**
 * 고쳐 달라는 글을 세 번째 복사했을 때(설계 7장): AI와 몇 번을 주고받아도 안 고쳐지는 오류는 Ourkit 쪽 문제일 수
 * 있어서, 코드를 보내 달라고 한 번만 묻습니다. 보내면 고친 뒤 홈에서 알려 드립니다.
 */
function ReportAsk(props: {
  onSend: () => Promise<void>;
  onAnswer: (a: "send" | "later") => void;
  onClose: () => void;
}) {
  const toast = useToast();
  const [state, setState] = useState<"ask" | "busy" | "sent">("ask");
  const send = async () => {
    if (state !== "ask") return;
    props.onAnswer("send");
    setState("busy");
    try {
      await props.onSend();
      setState("sent");
    } catch (e) {
      setState("ask");
      toast(errorText(e));
    }
  };
  return (
    <section aria-label="잘 안 되나요?" className="rounded-md border border-line bg-surface p-3">
      {state === "sent" ? (
        <output className="flex items-start gap-2">
          <CheckCircle size={20} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
          <p className="flex-1 text-sm">
            보내 주셔서 고마워요. 살펴보고 고치면 홈 화면에서 알려 드릴게요.
          </p>
          <button
            type="button"
            aria-label="닫기"
            onClick={props.onClose}
            className="rounded p-1 text-muted hover:bg-ink/5"
          >
            <X size={16} />
          </button>
        </output>
      ) : (
        <div className="space-y-3">
          <div>
            <p className="text-sm font-semibold">잘 안 되나요? 코드를 보내 주시면 저희가 볼게요</p>
            <p className="mt-1 text-xs text-muted">
              지금 코드와 검사·오류 내용이 Ourkit 운영자에게 가요. 고치면 알려 드릴게요.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" onClick={send} disabled={state === "busy"}>
              {state === "busy" ? "보내는 중…" : "코드 보내기"}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                props.onAnswer("later");
                props.onClose();
              }}
            >
              괜찮아요
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

/** 만드는 순서대로(① 생각 → ② AI → ③ 코드 넣기·검사 → 미리보기), 막힌 게 아니면 맨 끝 */
const EXIT_REASONS: { reason: ExitReason; label: string }[] = [
  { reason: "idea_hard", label: "뭘 만들지 막막했어요" },
  { reason: "ai_hard", label: "AI 쓰기가 어려웠어요" },
  { reason: "no_code", label: "AI가 코드를 안 줬어요" },
  { reason: "copy_hard", label: "복사·붙여넣기가 어려웠어요" },
  { reason: "error_stuck", label: "오류가 안 고쳐졌어요" },
  { reason: "not_wanted", label: "생각한 앱이 아니었어요" },
  { reason: "too_long", label: "너무 오래 걸렸어요" },
];

/**
 * 지난번에 올리지 않고 나간 사람에게 한 번만 묻기(설계 7장). 나가는 순간에는 붙잡을 수 없어서 돌아왔을 때 묻고,
 * 고르기만 하면 되게 합니다. 7일에 한 번까지.
 */
function ExitReasonAsk(props: { kind: SpaceKind }) {
  const { ask, answer } = useExitReasonAsk(props.kind);
  const toast = useToast();
  if (!ask) return null;
  return (
    <section aria-label="지난번엔 어디서 막혔나요?" className="mt-4">
      <Card className="space-y-3">
        <div className="flex items-start gap-2">
          <p className="flex-1 text-[15px] font-semibold">지난번엔 어디서 막혔나요?</p>
          <button
            type="button"
            aria-label="묻지 않기"
            onClick={() => answer("skip")}
            className="-m-1 inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-ink/5"
          >
            <X size={18} />
          </button>
        </div>
        <p className="-mt-2 text-sm text-muted">골라 주시면 더 쉽게 고칠게요.</p>
        <div className="flex flex-wrap gap-2">
          {EXIT_REASONS.map((r) => (
            <Button
              key={r.reason}
              variant="secondary"
              size="sm"
              onClick={() => {
                answer(r.reason);
                toast("알려 주셔서 고마워요");
              }}
            >
              {r.label}
            </Button>
          ))}
        </div>
        <div className="border-t border-line pt-3">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              answer("later");
              toast("좋아요, 이어서 만들어 보세요");
            }}
          >
            막힌 건 없어요, 이어서 할게요
          </Button>
        </div>
      </Card>
    </section>
  );
}

/** 번호(끝나면 체크)와 제목이 있는 단계 칸 */
function Step(props: { n: number; id: string; title: string; done: boolean; children: ReactNode }) {
  return (
    <Card
      id={props.id}
      className="mt-3 scroll-mt-4 space-y-3"
      aria-label={`${props.n}단계: ${props.title}`}
    >
      <h2 className="flex items-center gap-2 font-semibold">
        <span
          className={cn(
            "flex size-6 shrink-0 items-center justify-center rounded-full text-sm",
            props.done ? "bg-emerald-600 text-white" : "bg-accent text-white",
          )}
          aria-label={props.done ? "끝남" : undefined}
        >
          {props.done ? <Check size={14} weight="bold" /> : props.n}
        </span>
        {props.title}
      </h2>
      {props.children}
    </Card>
  );
}

/**
 * 복사했는지 확실히 알 수 있게 창으로 알리고, 다음에 할 일(② AI 열기)을 알려 줍니다.
 * 버튼 복사가 막힌 브라우저면 글을 직접 보여 줘 손으로 복사하게 합니다.
 */
function CopiedDialog(props: {
  state: "done" | "failed" | null;
  text: string;
  onNext: () => void;
  onClose: () => void;
}) {
  const done = props.state === "done";
  return (
    <AlertDialog.Root open={props.state !== null} onOpenChange={(o) => !o && props.onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <AlertDialog.Content className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-surface p-5 text-ink shadow-xl sm:bottom-auto sm:top-1/3">
          <AlertDialog.Title className="flex items-center gap-2 font-display text-xl">
            {done ? (
              <>
                <CheckCircle size={26} weight="fill" className="text-emerald-600" /> 복사했어요
              </>
            ) : (
              "버튼으로 복사가 안 됐어요"
            )}
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-2 text-[15px] text-muted">
              {done ? (
                <>
                  <p>AI에게 보낼 부탁 글이 복사됐어요.</p>
                  <p className="text-ink">
                    다음 할 일: ②에서 AI를 열고, 대화창에 붙여 넣어 보내요.
                  </p>
                </>
              ) : (
                <>
                  <p>아래 글을 꾹 눌러 '전체 선택' → '복사'를 해 주세요.</p>
                  <Textarea
                    readOnly
                    value={props.text}
                    rows={5}
                    aria-label="AI에게 보낼 부탁 글"
                    className="font-mono text-xs"
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </>
              )}
            </div>
          </AlertDialog.Description>
          <div className="mt-5 flex gap-2">
            {!done && (
              <AlertDialog.Cancel asChild>
                <Button variant="secondary" className="flex-1">
                  닫기
                </Button>
              </AlertDialog.Cancel>
            )}
            <AlertDialog.Action asChild>
              <Button className="flex-1" onClick={props.onNext}>
                {done ? "다음: AI 열기" : "복사했어요, 다음으로"}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

const TROUBLES = [
  {
    q: "ChatGPT 화면이 계속 새로고침돼요",
    a: "로그인하지 않았을 때 자주 생겨요. 화면의 '로그인'을 눌러 로그인(무료 가입도 돼요)한 뒤, 부탁 글을 다시 붙여 넣어 보내요.",
  },
  {
    q: "AI가 어떤 앱인지 되물어요",
    a: "원하는 것을 짧게 대답해 주면 이어서 코드를 줘요.",
  },
  {
    q: "코드가 여러 덩어리로 나뉘거나, 설명만 길어요",
    a: "아래 말을 복사해 같은 대화창에 보내요.",
    say: ASK_WHOLE_CODE,
  },
  {
    q: "코드를 쓰다가 중간에 멈췄어요",
    a: "아래 말을 복사해 같은 대화창에 보내요.",
    say: ASK_CUT_CODE,
  },
] as const;

/** AI 쪽에서 자주 막히는 순간과 그때 보낼 말 */
function AiTroubles() {
  const toast = useToast();
  return (
    <details className="rounded-md bg-bg px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium">AI가 이상하게 대답했나요?</summary>
      <ul className="mt-2 space-y-3">
        {TROUBLES.map((t) => (
          <li key={t.q}>
            <p className="font-medium">{t.q}</p>
            <p className="text-muted">{t.a}</p>
            {"say" in t && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="mt-1"
                onClick={async () =>
                  toast(
                    (await copyText(t.say))
                      ? "복사했어요. AI 대화창에 붙여 넣어 보내 주세요"
                      : "복사하지 못했어요",
                  )
                }
              >
                <Copy size={16} /> 보낼 말 복사
              </Button>
            )}
          </li>
        ))}
      </ul>
    </details>
  );
}
