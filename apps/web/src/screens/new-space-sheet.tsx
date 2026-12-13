import { SPACE_KIND_LABEL, SPACE_NAME_MAX, type Space, type SpaceKind } from "@ourkit/schema";
import { CheckCircle, X } from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type FormEvent, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { SPACE_KIND_ICON, SPACE_NAME_EXAMPLE } from "../lib/space-kind";
import {
  SPACE_KIND_ABOUT,
  SPACE_KIND_SHORT,
  SPACE_KIND_TINT,
  SPACE_NAME_SUGGESTIONS,
  nameAfterKindChange,
} from "../lib/space-kind-style";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { ErrorNote } from "../ui/page";

const KINDS = Object.keys(SPACE_KIND_LABEL) as SpaceKind[];

/**
 * 새 공간 만들기: 아래에서 올라오는 창. 종류(2×2) → 설명 한 줄 → 이름(추천 칩) → 만들기.
 * 닫으면 고른 것이 사라지고, 다시 열면 처음부터(또는 `kind` 로 고른 채) 시작합니다.
 */
export function NewSpaceSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 미리 골라 둘 종류(추천 앱에서 맞는 공간이 없을 때 등) */
  kind?: SpaceKind | null;
  /** 만든 뒤 갈 곳. 기본은 그 공간 화면 */
  next?: (s: Space) => string;
}) {
  return (
    <AlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="fixed inset-0 z-40 bg-[rgb(41_37_36/0.45)] motion-safe:animate-[ok-fade-in_.18s_ease-out]"
          onClick={() => props.onOpenChange(false)}
        />
        <AlertDialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-2.5 text-ink shadow-[0_-8px_32px_rgb(41_37_36/0.18)] motion-safe:animate-[ok-sheet-up_.24s_cubic-bezier(.2,.8,.2,1)]">
          <SheetBody
            kind={props.kind ?? null}
            next={props.next}
            onClose={() => props.onOpenChange(false)}
          />
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function SheetBody(props: {
  kind: SpaceKind | null;
  next?: (s: Space) => string;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SpaceKind | null>(props.kind);
  const [name, setName] = useState(() => (props.kind ? nameAfterKindChange("", props.kind) : ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = (k: SpaceKind) => {
    setKind(k);
    setName((n) => nameAfterKindChange(n, k));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!kind || !name.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const s = await api.spaces.create({ name, kind });
      navigate(props.next ? props.next(s) : `/s/${s.id}`);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <>
      <div aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-line" />
      <div className="mt-3 flex items-center">
        <AlertDialog.Title className="flex-1 font-display text-[25px] leading-tight">
          새 공간 만들기
        </AlertDialog.Title>
        <AlertDialog.Cancel asChild>
          <button
            type="button"
            aria-label="닫기"
            className="flex size-10 items-center justify-center rounded-full bg-[#F3EBE1] text-ink hover:bg-[#EADFD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X size={20} weight="bold" />
          </button>
        </AlertDialog.Cancel>
      </div>
      <AlertDialog.Description className="mt-1 text-[15px] text-muted">
        누구와 함께 쓸 공간인가요?
      </AlertDialog.Description>

      <form onSubmit={submit} className="mt-4">
        <fieldset className="grid grid-cols-2 gap-2.5" disabled={busy}>
          <legend className="sr-only">공간 종류</legend>
          {KINDS.map((k) => {
            const on = k === kind;
            const tint = SPACE_KIND_TINT[k];
            const I = SPACE_KIND_ICON[k];
            return (
              <label
                key={k}
                className={cn(
                  "relative flex min-h-[96px] cursor-pointer flex-col justify-between rounded-[18px] border-2 p-3.5 transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
                  on ? `${tint.bg} ${tint.border}` : "border-line bg-surface hover:bg-bg",
                )}
              >
                <input
                  type="radio"
                  className="sr-only"
                  name="공간 종류"
                  value={k}
                  checked={on}
                  onChange={() => pick(k)}
                />
                <span
                  aria-hidden
                  className={cn(
                    "flex size-9 items-center justify-center rounded-full",
                    on ? "bg-white" : tint.bg,
                    tint.fg,
                  )}
                >
                  <I size={20} weight="fill" />
                </span>
                <span className="mt-2 block">
                  <span className="block text-base font-bold">{SPACE_KIND_LABEL[k]}</span>
                  <span className="block text-[13px] text-muted">{SPACE_KIND_SHORT[k]}</span>
                </span>
                {on && (
                  <CheckCircle
                    aria-hidden
                    size={22}
                    weight="fill"
                    className={cn("absolute right-2.5 top-2.5", tint.fg)}
                  />
                )}
              </label>
            );
          })}
        </fieldset>

        <p aria-live="polite" className="mt-3 rounded-xl bg-bg px-3.5 py-2.5 text-sm text-muted">
          {kind ? SPACE_KIND_ABOUT[kind] : "종류를 고르면 어울리는 앱을 먼저 보여 드려요."}
        </p>

        <label htmlFor="new-space-name" className="mt-5 block text-sm font-semibold">
          공간 이름
        </label>
        <input
          id="new-space-name"
          aria-label="새 공간 이름"
          value={name}
          maxLength={SPACE_NAME_MAX}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
          placeholder={`예: ${SPACE_NAME_EXAMPLE[kind ?? "friends"]}`}
          className="mt-2 h-[50px] w-full rounded-[14px] border border-line bg-surface px-4 text-base text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
        />
        {kind && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {SPACE_NAME_SUGGESTIONS[kind].map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={name.trim() === n}
                onClick={() => setName(n)}
                className={cn(
                  "h-9 rounded-full border px-3.5 text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  name.trim() === n
                    ? "border-ink bg-ink text-white"
                    : "border-line bg-surface text-ink hover:bg-bg",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        )}

        {err && (
          <div className="mt-4">
            <ErrorNote>{err}</ErrorNote>
          </div>
        )}

        <Button
          type="submit"
          disabled={!kind || !name.trim() || busy}
          className="mt-6 h-[54px] w-full rounded-2xl text-base disabled:bg-[#F2B8B5] disabled:opacity-100"
        >
          만들기
        </Button>
      </form>
    </>
  );
}
