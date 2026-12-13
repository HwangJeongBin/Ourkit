import {
  ERROR_REPORT_COMMENT_MAX,
  ERROR_REPORT_ERRORS_MAX,
  ERROR_REPORT_MESSAGE_MAX,
  type ErrorReportCategory,
} from "@ourkit/schema";
import { CaretRight, CheckCircle, Megaphone } from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useState } from "react";
import { cn } from "../../lib/cn";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { Textarea } from "../../ui/input";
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

/** "잘 안 되나요?"에서 고르는 종류. 사용자 말로 적고, 운영자 쪽에서는 category 로 나눠 봅니다. */
export const ASK_CATEGORIES: { id: ErrorReportCategory; label: string; hint: string }[] = [
  {
    id: "request",
    label: "원하는 대로 안 만들어졌어요",
    hint: "부탁한 내용이 빠졌거나 다르게 만들어졌어요",
  },
  {
    id: "run",
    label: "만든 앱이 제대로 안 돌아가요",
    hint: "버튼이 안 눌리거나, 화면이 이상하거나, 멈춰요",
  },
  {
    id: "flow",
    label: "어떻게 하는지 모르겠어요",
    hint: "다음에 뭘 할지 모르겠거나 넘어가지 않아요",
  },
  { id: "other", label: "다른 문제예요", hint: "" },
];

/** 보낸 신고 id 를 돌려주면, 사용자가 한 줄을 덧붙일 수 있습니다. */
export type AskReportSend = (category: ErrorReportCategory) => Promise<string>;
export type AskReportComment = (id: string, text: string) => Promise<void>;

/**
 * "잘 안 되나요? Ourkit에 알리기": 오류가 보이지 않아도 언제든 보내는 길.
 * 누르면 종류 4개만 뜨고, 하나 고르면 바로 보냅니다(지금 단계·설명·코드는 화면이 알아서 붙임).
 * 보낸 뒤에 한 줄 덧붙이기는 하고 싶은 사람만. compact 는 미리보기 위쪽 줄처럼 좁은 자리에 둘 때.
 */
export function AskReport(props: {
  onSend: AskReportSend;
  onComment: AskReportComment;
  compact?: boolean;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<ErrorReportCategory | "comment" | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [text, setText] = useState("");

  const close = () => {
    if (busy) return;
    setOpen(false);
    setSentId(null);
    setText("");
  };
  const send = async (category: ErrorReportCategory) => {
    if (busy) return;
    setBusy(category);
    try {
      setSentId(await props.onSend(category));
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(null);
    }
  };
  const comment = async () => {
    if (!sentId || !text.trim() || busy) return;
    setBusy("comment");
    try {
      await props.onComment(sentId, text.trim());
      setBusy(null);
      toast("덧붙여 보냈어요. 고마워요");
      close();
    } catch (e) {
      setBusy(null);
      toast(errorText(e));
    }
  };

  return (
    <>
      {props.compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-3 text-sm font-medium text-ink shadow-sm transition hover:bg-ink/5 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Megaphone size={16} className="text-accent" /> 잘 안 되나요?
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="잘 안 되나요? Ourkit에 알리기"
          className="mt-6 flex w-full items-center gap-3 rounded-[18px] border border-line bg-surface px-4 py-3 text-left shadow-sm transition hover:bg-ink/[0.03] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <span
            aria-hidden
            className="flex size-10 shrink-0 items-center justify-center rounded-full bg-accent/10 text-accent"
          >
            <Megaphone size={20} weight="fill" />
          </span>
          <span className="min-w-0 flex-1" aria-hidden>
            <span className="block text-[15px] font-semibold text-ink">잘 안 되나요?</span>
            <span className="block text-[13px] text-muted">
              Ourkit에 알려 주시면 저희가 살펴볼게요
            </span>
          </span>
          <CaretRight size={18} weight="bold" aria-hidden className="shrink-0 text-muted" />
        </button>
      )}

      <AlertDialog.Root open={open} onOpenChange={(o) => !o && close()}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
          <AlertDialog.Content
            className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-surface p-5 text-ink shadow-xl sm:bottom-auto sm:top-1/4"
            onEscapeKeyDown={close}
          >
            {sentId ? (
              <>
                <AlertDialog.Title className="flex items-center gap-2 font-display text-xl">
                  <CheckCircle size={26} weight="fill" className="text-emerald-600" /> 보냈어요
                </AlertDialog.Title>
                <AlertDialog.Description className="mt-2 text-[15px] text-muted">
                  고치면 홈에서 알려 드릴게요. 더 알려 주실 게 있으면 적어 주세요(안 적어도 돼요).
                </AlertDialog.Description>
                <Textarea
                  aria-label="덧붙일 말"
                  className="mt-3"
                  rows={3}
                  maxLength={ERROR_REPORT_COMMENT_MAX}
                  value={text}
                  placeholder="예: 점수판을 부탁했는데 점수가 안 보여요"
                  onChange={(e) => setText(e.target.value)}
                />
                <div className="mt-4 flex gap-2">
                  <Button variant="secondary" className="flex-1" onClick={close}>
                    닫기
                  </Button>
                  <Button
                    className="flex-1"
                    onClick={comment}
                    disabled={!text.trim() || busy !== null}
                  >
                    {busy === "comment" ? "보내는 중…" : "덧붙여 보내기"}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <AlertDialog.Title className="font-display text-xl">
                  무엇이 안 됐나요?
                </AlertDialog.Title>
                <AlertDialog.Description className="mt-1 text-sm text-muted">
                  고르면 바로 보내요. 지금 단계와 적은 설명, 넣은 코드가 Ourkit 운영자에게 가요.
                </AlertDialog.Description>
                <div className="mt-4 space-y-2">
                  {ASK_CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      disabled={busy !== null}
                      onClick={() => send(c.id)}
                      className="block w-full rounded-lg border border-line bg-surface px-4 py-3 text-left hover:bg-bg disabled:opacity-60"
                    >
                      <span className="block font-semibold">
                        {busy === c.id ? "보내는 중…" : c.label}
                      </span>
                      {c.hint && <span className="mt-0.5 block text-sm text-muted">{c.hint}</span>}
                    </button>
                  ))}
                </div>
                <Button variant="ghost" className="mt-3 w-full" onClick={close}>
                  닫기
                </Button>
              </>
            )}
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </>
  );
}
