import {
  ArrowSquareOut,
  CheckCircle,
  Copy,
  FileArrowUp,
  FileHtml,
  Info,
  Warning,
  WarningCircle,
} from "@phosphor-icons/react";
import { useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { copyText } from "../../lib/share";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/input";
import { useToast } from "../../ui/toast";
import { AI_LINKS, type CheckLevel, type HtmlCheck, buildCheckFixPrompt } from "./make";

/**
 * 코드 넣는 두 가지 방법: ① AI 답의 코드를 붙여 넣기(대부분) ② AI 가 파일로 줬을 때 .html 파일에서 불러오기.
 * 둘 중 하나만 하면 된다는 걸 "또는" 으로 나눠 보여 줍니다. 파일은 브라우저에서 읽기만 하고 바로 보내지 않습니다.
 */
export function HtmlSourceField(props: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const change = (v: string, from: string | null = null) => {
    setFileName(from);
    props.onChange(v);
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
        <Textarea
          id={props.id}
          value={props.value}
          onChange={(e) => change(e.target.value)}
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

      <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        또는
        <span className="h-px flex-1 bg-line" />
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
              change(await f.text(), f.name);
            } catch {
              props.onError("파일을 읽지 못했어요.");
            }
          }}
        />
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={() => file.current?.click()}
        >
          <FileArrowUp size={18} /> .html 파일에서 불러오기
        </Button>
        <p className="mt-1.5 text-xs text-muted">
          AI가 코드를 파일로 줬을 때만 쓰세요. 코드를 붙여 넣었다면 필요 없어요.
        </p>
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

/**
 * 올리기 전 검사 결과(사람 말로 짧게). 고칠 수 있는 것이 있으면 AI에게 보낼 글(규칙 + 고칠 점 + 지금 코드)을
 * 바로 복사하게 해 줍니다. 저장·서버를 몰라도 "복사 → AI에 붙여 넣기 → 새 코드 넣기"만 하면 되게.
 */
export function CheckList(props: { check: HtmlCheck; source: string }) {
  const fix = buildCheckFixPrompt(props.check, props.source);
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
      {fix && <FixGuide key={fix.text} fix={fix} blocked={!props.check.ok} />}
    </div>
  );
}

const FIX_STEPS = {
  ask: {
    button: "AI에게 보낼 말 복사",
    steps: [
      "아래 버튼을 눌러 AI에게 보낼 말을 복사해요.",
      "코드를 받았던 그 AI 대화창에 이어서 붙여 넣고 보내요.",
      "AI가 새로 준 코드 상자 오른쪽 위 '복사'를 누르고, 위 칸의 코드를 지운 뒤 붙여 넣어요.",
    ],
  },
  fix: {
    button: "고쳐 달라는 글 복사",
    steps: [
      "아래 버튼을 눌러 고쳐 달라는 글을 복사해요. 지금 코드도 함께 들어가요.",
      "ChatGPT나 Claude 대화창에 붙여 넣고 보내요. 새 대화여도 괜찮아요.",
      "AI가 새로 준 코드 상자 오른쪽 위 '복사'를 누르고, 위 칸의 코드를 지운 뒤 붙여 넣어요.",
    ],
  },
} as const;

/**
 * 검사에서 문제가 나왔을 때 "그래서 뭘 하면 되는지"를 순서대로 알려 줍니다(2-8 휴대폰 검증: 오류만 보이고
 * 할 일이 안 보였음). 복사됐는지 버튼 모양으로도 남기고, 복사가 막힌 브라우저에서는 글을 직접 보여 줍니다.
 */
function FixGuide(props: { fix: { kind: "ask" | "fix"; text: string }; blocked: boolean }) {
  const toast = useToast();
  const [copied, setCopied] = useState<boolean | null>(null);
  const guide = FIX_STEPS[props.fix.kind];
  const copy = async () => {
    const ok = await copyText(props.fix.text);
    setCopied(ok);
    toast(ok ? "복사했어요. 이제 AI 대화창에 붙여 넣어 주세요" : "복사하지 못했어요");
  };
  return (
    <section
      aria-label="이렇게 고쳐요"
      className={cn("space-y-3 rounded-md px-3 py-3", props.blocked ? "bg-red-50" : "bg-bg")}
    >
      <p className="text-sm font-semibold">
        {props.blocked
          ? "이대로는 올릴 수 없어요. 이렇게 고쳐요"
          : "AI에게 고쳐 달라고 할 수 있어요"}
      </p>
      <ol className="list-decimal space-y-1 pl-5 text-sm">
        {guide.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <Button
        type="button"
        variant={copied ? "secondary" : props.blocked ? "default" : "secondary"}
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
      <div className="grid grid-cols-2 gap-2">
        {AI_LINKS.map((l) => (
          <Button key={l.name} variant="secondary" size="sm" asChild>
            <a href={l.url} target="_blank" rel="noopener noreferrer">
              {l.name} 열기 <ArrowSquareOut size={14} />
            </a>
          </Button>
        ))}
      </div>
      {!props.blocked && <p className="text-xs text-muted">이대로 올려도 앱은 열려요.</p>}
    </section>
  );
}
