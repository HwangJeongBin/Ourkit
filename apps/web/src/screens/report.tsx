import {
  REPORT_REASONS,
  REPORT_REASON_LABEL,
  type ReportInput,
  type ReportReason,
} from "@ourkit/schema";
// shadcn/ui AlertDialog(MIT, Radix Primitives 기반)를 바탕으로 만든 신고 창입니다.
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type FormEvent, useState } from "react";
import { errorText } from "../lib/errors";
import { Button } from "../ui/button";
import { Choice } from "../ui/choice";
import { Label, Textarea } from "../ui/input";
import { ErrorNote } from "../ui/page";
import { useToast } from "../ui/toast";

const DETAIL_MAX = 500;
const OPTIONS = REPORT_REASONS.map((value) => ({ value, label: REPORT_REASON_LABEL[value] }));

/** 공개 링크 앱 신고(Apple 1.2). 참여하지 않았거나 로그인하지 않아도 보낼 수 있어요. */
export function ReportButton(props: {
  onReport: (input: ReportInput) => Promise<unknown>;
  className?: string;
  /** 창 안내 문구(기본: 공개 링크 앱) */
  about?: string;
}) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const reset = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setReason(null);
      setDetail("");
      setErr(null);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason) {
      setErr("신고하는 까닭을 골라 주세요.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const d = detail.trim();
      await props.onReport(d ? { reason, detail: d } : { reason });
      reset(false);
      toast("신고했어요. 확인한 뒤 조치할게요.");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AlertDialog.Root open={open} onOpenChange={reset}>
      <AlertDialog.Trigger asChild>
        <button
          type="button"
          className={
            props.className ?? "text-xs font-semibold text-muted underline-offset-4 hover:underline"
          }
        >
          신고하기
        </button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <AlertDialog.Content className="fixed inset-x-4 bottom-4 z-50 mx-auto max-h-[90dvh] max-w-md overflow-y-auto rounded-xl bg-surface p-5 text-ink shadow-xl sm:bottom-auto sm:top-[10%]">
          <form onSubmit={submit}>
            <AlertDialog.Title className="font-display text-xl">이 앱 신고하기</AlertDialog.Title>
            <AlertDialog.Description className="mt-2 text-sm text-muted">
              {props.about ??
                "Ourkit 운영자가 확인해요. 여러 사람이 신고하면 확인할 때까지 링크를 잠시 닫아요."}
            </AlertDialog.Description>
            <div className="mt-4">
              <Choice
                name="신고 사유"
                value={reason ?? ("" as ReportReason)}
                options={OPTIONS}
                onChange={setReason}
                disabled={busy}
              />
            </div>
            <div className="mt-3">
              <Label htmlFor="report-detail">자세한 내용 (선택)</Label>
              <Textarea
                id="report-detail"
                value={detail}
                maxLength={DETAIL_MAX}
                placeholder="어떤 점이 문제인지 알려 주시면 빨리 확인할 수 있어요."
                onChange={(e) => setDetail(e.target.value)}
              />
            </div>
            {err && (
              <div className="mt-3">
                <ErrorNote>{err}</ErrorNote>
              </div>
            )}
            <div className="mt-5 flex gap-2">
              <AlertDialog.Cancel asChild>
                <Button type="button" variant="secondary" className="flex-1">
                  취소
                </Button>
              </AlertDialog.Cancel>
              <Button type="submit" variant="danger" className="flex-1" disabled={busy}>
                신고하기
              </Button>
            </div>
          </form>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
