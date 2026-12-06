import { CheckCircle, FileArrowUp, Info, Warning, WarningCircle } from "@phosphor-icons/react";
import { useRef } from "react";
import { cn } from "../../lib/cn";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/input";
import type { CheckLevel, HtmlCheck } from "./make";

/** 붙여 넣기 칸 + .html 파일 올리기. 파일은 브라우저에서 읽기만 하고 바로 보내지 않습니다. */
export function HtmlSourceField(props: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  onError: (msg: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <Textarea
        id={props.id}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
        aria-label="HTML 코드"
        placeholder="AI가 준 코드를 여기에 붙여 넣어 주세요"
        rows={6}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        className="font-mono text-xs leading-relaxed"
      />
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
            props.onChange(await f.text());
          } catch {
            props.onError("파일을 읽지 못했어요.");
          }
        }}
      />
      <div className="flex gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={() => file.current?.click()}>
          <FileArrowUp size={18} /> 파일 올리기
        </Button>
        {props.value && (
          <Button type="button" variant="ghost" size="sm" onClick={() => props.onChange("")}>
            지우기
          </Button>
        )}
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

/** 올리기 전 검사 결과(사람 말로 짧게) */
export function CheckList(props: { check: HtmlCheck }) {
  return (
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
  );
}
