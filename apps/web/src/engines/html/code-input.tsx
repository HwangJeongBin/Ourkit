import {
  ArrowSquareOut,
  CheckCircle,
  Clipboard,
  Copy,
  FileArrowUp,
  FileHtml,
  Info,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useEffect, useRef, useState } from "react";
import { useAgeGroup } from "../../lib/age";
import { cn } from "../../lib/cn";
import { copyText, readClipboard } from "../../lib/share";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/input";
import { useToast } from "../../ui/toast";
import {
  type CheckLevel,
  type HtmlCheck,
  aiLinksFor,
  buildCheckFixPrompt,
  checkProblems,
} from "./make";
import { type ReportError, ReportErrorButton } from "./report-error";

/**
 * 코드 넣는 두 가지 방법: ① AI 답의 코드를 붙여 넣기(대부분) ② AI 가 파일로 줬을 때 .html 파일에서 불러오기.
 * 붙여 넣기가 대부분이라 파일 불러오기는 아래에 작은 버튼으로 둡니다. 파일은 브라우저에서 읽기만 하고 바로 보내지 않습니다.
 */
export function HtmlSourceField(props: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
  /** 지금 할 일이 붙여 넣기일 때만 주 버튼 모양으로(한 화면에 빨간 버튼이 여러 개면 무엇을 누를지 헷갈림) */
  pasteFirst?: boolean;
  /** 사용 기록용: 코드를 어떻게 넣었나(버튼·직접 붙여 넣기·파일)와 글자 수 */
  onPasted?: (how: "button" | "manual" | "file", length: number) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const toast = useToast();
  const change = (v: string, from: string | null = null) => {
    setFileName(from);
    props.onChange(v);
  };
  // 휴대폰에서 긴 칸을 꾹 눌러 붙여 넣기가 어려워서, 버튼 한 번으로 붙여 넣게 합니다(막힌 브라우저면 방법을 알려 줌).
  // 앱에서는 기기 클립보드를 직접 읽어서(앱 웹뷰는 브라우저 방식 읽기를 막음) 버튼이 늘 됩니다.
  const paste = async () => {
    const t = await readClipboard();
    if (t === null) {
      toast("버튼으로는 붙여 넣을 수 없어요. 아래 칸을 꾹 눌러 '붙여넣기'를 골라 주세요");
      document.getElementById(props.id)?.focus();
      return;
    }
    if (t.trim()) {
      change(t);
      props.onPasted?.("button", t.length);
      toast("붙여 넣었어요");
      return;
    }
    toast("복사한 코드가 없어요. AI 화면에서 코드 상자의 '복사'를 먼저 눌러 주세요");
  };
  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
          <label htmlFor={props.id} className="text-sm font-medium">
            코드 붙여 넣기
          </label>
          {props.value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => change("")}>
              지우기
            </Button>
          )}
        </div>
        {!props.value && (
          <Button
            type="button"
            variant={props.pasteFirst ? "default" : "secondary"}
            className="mb-2 w-full"
            onClick={paste}
          >
            <Clipboard size={18} /> 복사한 코드 붙여 넣기
          </Button>
        )}
        <Textarea
          id={props.id}
          value={props.value}
          onChange={(e) => change(e.target.value)}
          onPaste={(e) => props.onPasted?.("manual", e.clipboardData.getData("text").length)}
          placeholder="AI가 준 코드를 복사해서 여기에 붙여 넣어 주세요"
          rows={6}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          className="font-mono text-xs leading-relaxed"
        />
        {fileName && (
          <p className="mt-1.5 flex items-center gap-1 text-xs text-muted">
            <FileHtml size={16} /> {fileName}에서 불러왔어요
          </p>
        )}
      </div>

      <div>
        <input
          ref={file}
          type="file"
          accept=".html,.htm,text/html"
          className="hidden"
          data-testid="html-file"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (!f) return;
            if (f.size > 2 * 1024 * 1024) {
              props.onError("파일이 너무 커요. 1MB 이하만 올릴 수 있어요.");
              return;
            }
            try {
              const text = await f.text();
              change(text, f.name);
              props.onPasted?.("file", text.length);
            } catch {
              props.onError("파일을 읽지 못했어요.");
            }
          }}
        />
        {/* AI가 코드를 파일로 줬을 때만 쓰는 길이라 작게 */}
        <button
          type="button"
          className="inline-flex min-h-11 items-center gap-1.5 text-sm text-muted underline-offset-2 hover:underline"
          onClick={() => file.current?.click()}
        >
          <FileArrowUp size={16} /> 파일로 받았나요? .html 파일에서 불러오기
        </button>
      </div>
    </div>
  );
}

const ICON: Record<CheckLevel, { Icon: typeof Info; className: string }> = {
  ok: { Icon: CheckCircle, className: "text-emerald-600" },
  info: { Icon: Info, className: "text-sky-600" },
  warn: { Icon: Warning, className: "text-amber-600" },
  error: { Icon: WarningCircle, className: "text-red-600" },
};

const FIX_GUIDE_ID = "fix-guide";

/**
 * "이렇게 고쳐요" 안내로 화면을 옮기고 테두리를 잠깐 반짝여 눈에 띄게 합니다.
 * 붙여 넣은 칸 아래에 안내가 생겨도 휴대폰에서는 화면 밖이라 그냥 지나치기 쉬웠습니다.
 */
export function scrollToFixGuide() {
  const el = document.getElementById(FIX_GUIDE_ID);
  if (!el) return;
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  el.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "center" });
  const rgb = el.dataset.tone === "error" ? "220 38 38" : "217 119 6";
  el.animate?.(
    [{ boxShadow: `0 0 0 3px rgb(${rgb} / 0.9)` }, { boxShadow: `0 0 0 3px rgb(${rgb} / 0)` }],
    { duration: 1600, delay: reduce ? 0 : 300, iterations: 2, easing: "ease-out" },
  );
}

/**
 * 올리기 전 검사 결과(사람 말로 짧게). 고칠 수 있는 것이 있으면 AI에게 보낼 글(규칙 + 고칠 점 + 지금 코드)을
 * 바로 복사하게 해 줍니다. 저장·서버를 몰라도 "복사 → AI에 붙여 넣기 → 새 코드 넣기"만 하면 되게.
 * 새 문제(warn·error)가 생기면 안내로 화면을 옮깁니다. 한 글자씩 고칠 때마다 움직이지 않도록 문제 목록이
 * 달라졌을 때만.
 */
export function CheckList(props: {
  check: HtmlCheck;
  source: string;
  /** 사용 기록용: 고쳐 달라는 글(또는 AI에게 보낼 말)을 복사했을 때 */
  onFixCopy?: () => void;
  /** 있으면 고칠 점이 있을 때 "Ourkit에 이 오류 알리기"를 보여 줌 */
  onReport?: ReportError;
}) {
  const fix = buildCheckFixPrompt(props.check, props.source);
  const problems = checkProblems(props.check);
  const key = problems.join("\n");
  const seen = useRef("");
  useEffect(() => {
    if (key === seen.current) return;
    seen.current = key;
    if (key) scrollToFixGuide();
  }, [key]);
  const tone = !props.check.ok ? "error" : problems.length ? "warn" : "info";
  return (
    <div className="space-y-3">
      <ul className="space-y-1.5" aria-label="올리기 전 검사">
        {props.check.items.map((x) => {
          const { Icon, className } = ICON[x.level];
          return (
            <li key={x.text} className="flex items-start gap-2 text-sm">
              <Icon size={18} weight="fill" className={cn("mt-0.5 shrink-0", className)} />
              <span>{x.text}</span>
            </li>
          );
        })}
      </ul>
      {fix && (
        <FixGuide
          key={fix.text}
          fix={fix}
          tone={tone}
          onCopy={props.onFixCopy}
          onReport={tone === "info" ? undefined : props.onReport}
        />
      )}
    </div>
  );
}

const FIX_STEPS = {
  ask: {
    button: "AI에게 보낼 말 복사",
    steps: [
      "아래 버튼으로 복사해요.",
      "코드를 받았던 AI 대화에 붙여 넣어 보내요.",
      "AI가 준 새 코드로 위 칸을 바꿔요.",
    ],
  },
  fix: {
    button: "고쳐 달라는 글 복사",
    steps: [
      "아래 버튼으로 복사해요(지금 코드도 들어가요).",
      "쓰던 AI(ChatGPT 등) 대화창에 붙여 넣어 보내요.",
      "AI가 준 새 코드로 위 칸을 바꿔요.",
    ],
  },
} as const;

/**
 * 검사에서 문제가 나왔을 때 "그래서 뭘 하면 되는지"를 순서대로 알려 줍니다(2-8 휴대폰 검증: 오류만 보이고
 * 할 일이 안 보였음). 복사됐는지 버튼 모양으로도 남기고, 복사가 막힌 브라우저에서는 글을 직접 보여 줍니다.
 */
const GUIDE_TONE = {
  error: { title: "이대로는 올릴 수 없어요. 이렇게 고쳐요", bg: "bg-red-50" },
  warn: { title: "올리기 전에 고치는 게 좋아요. 이렇게 고쳐요", bg: "bg-amber-50" },
  info: { title: "AI에게 고쳐 달라고 할 수 있어요", bg: "bg-bg" },
} as const;

function FixGuide(props: {
  fix: { kind: "ask" | "fix"; text: string };
  tone: keyof typeof GUIDE_TONE;
  onCopy?: () => void;
  onReport?: ReportError;
}) {
  const blocked = props.tone === "error";
  const aiLinks = aiLinksFor(useAgeGroup());
  const toast = useToast();
  const [copied, setCopied] = useState<boolean | null>(null);
  const guide = FIX_STEPS[props.fix.kind];
  const copy = async () => {
    const ok = await copyText(props.fix.text);
    setCopied(ok);
    if (ok) props.onCopy?.();
    toast(ok ? "복사했어요. 이제 AI 대화창에 붙여 넣어 주세요" : "복사하지 못했어요");
  };
  return (
    <section
      id={FIX_GUIDE_ID}
      data-tone={props.tone}
      aria-label="이렇게 고쳐요"
      className={cn("scroll-mt-4 space-y-3 rounded-md px-3 py-3", GUIDE_TONE[props.tone].bg)}
    >
      <p className="text-sm font-semibold">{GUIDE_TONE[props.tone].title}</p>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {guide.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <Button
        type="button"
        variant={copied || props.tone === "info" ? "secondary" : "default"}
        className="w-full"
        onClick={copy}
      >
        {copied ? (
          <>
            <CheckCircle size={18} weight="fill" className="text-emerald-600" /> 복사했어요 · 다시
            복사
          </>
        ) : (
          <>
            <Copy size={18} /> {guide.button}
          </>
        )}
      </Button>
      {copied === false && (
        <div className="space-y-1">
          <p className="text-xs text-muted">
            이 브라우저에서는 버튼으로 복사가 안 돼요. 아래 글을 꾹 눌러 전체 선택한 뒤 복사해
            주세요.
          </p>
          <Textarea
            readOnly
            value={props.fix.text}
            rows={4}
            aria-label="AI에게 보낼 글"
            className="font-mono text-xs"
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
      <div className={cn("grid gap-2", aiLinks.length > 1 && "grid-cols-2")}>
        {aiLinks.map((l) => (
          <Button key={l.name} variant="secondary" size="sm" asChild>
            <a href={l.url} target="_blank" rel="noopener noreferrer">
              {l.name} 열기 <ArrowSquareOut size={14} />
            </a>
          </Button>
        ))}
      </div>
      <AiLoginNote compact />
      {!blocked && <p className="text-xs text-muted">이대로 올려도 앱은 열려요.</p>}
      {props.onReport && <ReportErrorButton onReport={props.onReport} />}
    </section>
  );
}

/**
 * 로그인하지 않은 ChatGPT 에 부탁 글을 붙여 넣으면 화면이 계속 새로고침되며 답을 받지 못하는 일이 있었습니다.
 * AI 를 여는 곳마다 미리 알립니다. compact 는 다른 안내 안에 작게 넣을 때.
 */
export function AiLoginNote(props: { compact?: boolean }) {
  // 만 18세 미만: ChatGPT 는 보호자 허락이 있어야 쓸 수 있어요(OpenAI 이용약관).
  const teen = useAgeGroup() !== "adult";
  const text = (
    <span>
      <b>ChatGPT는 꼭 로그인하고 써 주세요.</b> 무료 계정이면 충분해요.
      {teen && " 만 18세 미만이면 보호자 허락을 받고 써 주세요."}
    </span>
  );
  if (props.compact) return <p className="text-xs text-muted">{text}</p>;
  return (
    <p className="flex items-start gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
      <Warning size={18} weight="fill" className="mt-0.5 shrink-0 text-amber-600" />
      {text}
    </p>
  );
}

/**
 * 고칠 점(warn)이 남은 채로 올리려 할 때 한 번 더 묻는 창. 이대로 올려도 앱은 열리지만 제대로 동작하지 않을
 * 수 있어서, 기본 버튼은 "AI에게 고쳐 달라고 하기"(안내로 데려감)이고 원하면 그대로 올릴 수 있습니다.
 */
export function UploadWarnDialog(props: {
  /** 보여 줄 문제. null 이면 닫힘 */
  problems: string[] | null;
  uploadLabel: string;
  onFix: () => void;
  onUpload: () => void;
  onClose: () => void;
}) {
  return (
    <AlertDialog.Root open={props.problems !== null} onOpenChange={(o) => !o && props.onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <AlertDialog.Content
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-surface p-5 text-ink shadow-xl sm:bottom-auto sm:top-1/3"
          // 닫힌 뒤 안내로 스크롤하므로, 원래 누른 버튼으로 초점을 돌려 화면이 되돌아가지 않게
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <AlertDialog.Title className="flex items-center gap-2 font-display text-xl">
            <Warning size={26} weight="fill" className="text-amber-600" /> 고칠 점이 있어요
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-2 text-[15px] text-muted">
              <p>이대로 올려도 앱은 열리지만, 이런 문제가 있어요.</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
                {props.problems?.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
              <p>AI에게 고쳐 달라고 하면 금방 고칠 수 있어요.</p>
            </div>
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2">
            <AlertDialog.Action asChild>
              <Button className="w-full" onClick={props.onFix}>
                AI에게 고쳐 달라고 하기
              </Button>
            </AlertDialog.Action>
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" className="w-full" onClick={props.onUpload}>
                {props.uploadLabel}
              </Button>
            </AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
