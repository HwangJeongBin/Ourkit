import { ERROR_REPORT_ERRORS_MAX, ERROR_REPORT_MESSAGE_MAX } from "@ourkit/schema";
import { CheckCircle, Megaphone } from "@phosphor-icons/react";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { errorText } from "../../lib/errors";
import { useToast } from "../../ui/toast";
import type { RunError } from "./messages";

/** 실행 오류를 보낼 모양으로(앞의 것 10개, 글은 500자까지) */
export function toReportErrors(errors: RunError[]) {
  return errors.slice(0, ERROR_REPORT_ERRORS_MAX).map((e) => ({
    kind: e.kind,
    message: (e.where ? `[${e.where}] ${e.message}` : e.message).slice(0, ERROR_REPORT_MESSAGE_MAX),
  }));
}

/** 오류를 Ourkit에 보내는 일. 성공하면 끝나고, 실패하면 던집니다. */
export type ReportError = () => Promise<void>;

/**
 * "Ourkit에 이 오류 알리기"(사용 기록 설계 7장). 오류가 난 자리에 두고, 한 번 누르면 지금 코드와 오류 내용을
 * 운영자에게 보냅니다. 무엇이 가는지 한 줄로 알리고, 보낸 뒤에는 고치면 알려 드린다고 남깁니다.
 * dark 는 미리보기 위 어두운 오류 배너 안에 둘 때.
 */
export function ReportErrorButton(props: { onReport: ReportError; dark?: boolean }) {
  const toast = useToast();
  const [state, setState] = useState<"idle" | "busy" | "sent">("idle");
  const send = async () => {
    if (state !== "idle") return;
    setState("busy");
    try {
      await props.onReport();
      setState("sent");
    } catch (e) {
      setState("idle");
      toast(errorText(e));
    }
  };
  const muted = props.dark ? "text-white/70" : "text-muted";
  if (state === "sent") {
    return (
      <output
        className={cn("flex items-center justify-center gap-1.5 text-xs", muted)}
        data-testid="error-reported"
      >
        <CheckCircle size={16} weight="fill" className="text-emerald-500" />
        Ourkit에 보냈어요 · 고치면 알려 드릴게요
      </output>
    );
  }
  return (
    <div className="space-y-0.5 text-center">
      <button
        type="button"
        onClick={send}
        disabled={state === "busy"}
        className={cn(
          "inline-flex items-center gap-1.5 rounded px-2 py-1 text-sm font-medium underline-offset-2 hover:underline disabled:opacity-50",
          props.dark ? "text-white" : "text-ink",
        )}
      >
        <Megaphone size={16} />
        {state === "busy" ? "보내는 중…" : "Ourkit에 이 오류 알리기"}
      </button>
      <p className={cn("text-xs", muted)}>지금 코드와 오류 내용이 Ourkit 운영자에게 가요.</p>
    </div>
  );
}
