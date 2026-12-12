import { CaretDown, CaretUp, Copy, WarningCircle, X } from "@phosphor-icons/react";
import { useState } from "react";
import { copyText } from "../../lib/share";
import { useToast } from "../../ui/toast";
import { fixRequest } from "./make";
import type { RunError } from "./messages";
import { ReportErrorButton } from "./report-error";

/** 화면에 모아 두는 오류 수 */
export const MAX_ERRORS = 30;

/**
 * 실행 중 오류 알림(설계 2장 ⑥). 화면 위에 "문제가 생겼어요"와
 * AI 에게 보낼 고치기 문장 복사 버튼을 띄웁니다. 만든 사람·편집자·미리보기에만 보여 줍니다.
 */
export function ProblemBanner(props: {
  errors: RunError[];
  onCopy?: () => void;
  /** 있으면 "Ourkit에 이 오류 알리기"를 보여 줌(지금까지 모인 오류를 넘김) */
  onReport?: (errors: RunError[]) => Promise<void>;
}) {
  const report = props.onReport;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(0);
  const n = props.errors.length;
  // 닫은 뒤 새 오류가 생기면 다시 띄웁니다.
  if (n === 0 || n <= hidden) return null;

  const copy = async () => {
    const ok = await copyText(fixRequest(props.errors));
    if (ok) props.onCopy?.();
    toast(ok ? "복사했어요. AI에게 붙여 넣고 고친 코드를 받아 오세요" : "복사하지 못했어요");
  };

  return (
    <div className="absolute inset-x-0 top-0 z-10 p-2" role="alert">
      <div className="mx-auto max-w-md rounded-lg bg-ink/95 p-3 text-sm text-white shadow-lg">
        <div className="flex items-center gap-2">
          <WarningCircle size={20} weight="fill" className="shrink-0 text-red-400" />
          <span className="flex-1 font-semibold">
            문제가 생겼어요{" "}
            <span className="font-normal opacity-70">
              ({n}
              {n >= MAX_ERRORS ? "+" : ""})
            </span>
          </span>
          <button
            type="button"
            aria-label="오류 내용 보기"
            onClick={() => setOpen((v) => !v)}
            className="rounded p-1 hover:bg-white/10"
          >
            {open ? <CaretUp size={16} /> : <CaretDown size={16} />}
          </button>
          <button
            type="button"
            aria-label="닫기"
            onClick={() => {
              setHidden(n);
              setOpen(false);
            }}
            className="rounded p-1 hover:bg-white/10"
          >
            <X size={16} />
          </button>
        </div>
        <button
          type="button"
          onClick={copy}
          className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-white px-3 py-2 font-semibold text-ink"
        >
          <Copy size={16} /> AI에게 보낼 문장 복사
        </button>
        {report && (
          <div className="mt-2">
            <ReportErrorButton dark onReport={() => report(props.errors)} />
          </div>
        )}
        {open && (
          <ul className="mt-2 max-h-48 overflow-auto text-xs opacity-90">
            {props.errors.map((x, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: 오류는 순서대로 쌓이기만 합니다
              <li key={i} className="break-words py-1">
                {x.where && <span className="opacity-60">[{x.where}] </span>}
                {x.message}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
