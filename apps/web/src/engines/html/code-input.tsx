import {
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
import { type CheckLevel, type HtmlCheck, buildCheckFixPrompt } from "./make";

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
  const toast = useToast();
  const fixPrompt = buildCheckFixPrompt(props.check, props.source);
  const copy = async () => {
    if (!fixPrompt) return;
    const ok = await copyText(fixPrompt);
    toast(
      ok
        ? "복사했어요. AI 대화창에 붙여 넣고, 받은 새 코드를 위 칸에 다시 넣어 주세요"
        : "복사하지 못했어요",
    );
  };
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
      {props.check.ok && fixPrompt && (
        <div className="space-y-2 rounded-md bg-bg px-3 py-3">
          <p className="text-sm">
            AI에게 고쳐 달라고 할 수 있어요. 아래 글을 복사해 AI 대화창에 붙여 넣으면 고친 코드를
            줘요.
          </p>
          <Button type="button" variant="secondary" className="w-full" onClick={copy}>
            <Copy size={18} /> 고쳐 달라는 글 복사
          </Button>
          <p className="text-xs text-muted">이대로 올려도 앱은 열려요.</p>
        </div>
      )}
    </div>
  );
}
