import {
  type AppRecord,
  MESSAGE_MAX,
  MESSAGE_STYLES,
  MessageConfig,
  type MessageStyle,
} from "@ourkit/schema";
import { Check, Lock, PencilSimple, Trash } from "@phosphor-icons/react";
import { type FormEvent, useMemo, useState } from "react";
import { cn } from "../../lib/cn";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { Card } from "../../ui/card";
import { Confirm } from "../../ui/confirm";
import { Textarea } from "../../ui/input";
import { ErrorNote, Loading } from "../../ui/page";
import { accessFor } from "../access";
import type { RunnerProps } from "../types";
import { useCollection } from "../use-collection";
import { MESSAGE_INK, MESSAGE_STYLE_UI, messageOf, newestFirst } from "./logic";

type Access = ReturnType<typeof accessFor>;

/** 메시지 모으기(롤링페이퍼). 한 사람이 여러 장 남길 수 있고, 내 카드는 고치거나 지울 수 있습니다. */
export function MessageRunner(props: RunnerProps) {
  const parsed = useMemo(() => MessageConfig.safeParse(props.config), [props.config]);
  const messages = useCollection(props.data, "messages");
  const access = accessFor("message", "messages", props.viewer);
  const [err, setErr] = useState<string | null>(null);

  if (!parsed.success) return <ErrorNote>설정을 읽을 수 없어요.</ErrorNote>;
  const config = parsed.data;
  if (messages.records === null) {
    return messages.error ? <ErrorNote>{errorText(messages.error)}</ErrorNote> : <Loading />;
  }
  const list = newestFirst(messages.records);

  return (
    <div className="space-y-4">
      <div className="pt-2 text-center">
        <div className="text-5xl" aria-hidden>
          {config.theme.emoji}
        </div>
        <h1 className="mt-2 text-2xl">{props.title}</h1>
        {config.intro && (
          <p className="mt-2 whitespace-pre-line text-[15px] text-muted">{config.intro}</p>
        )}
      </div>

      {access.canAdd && (
        <Card>
          <MessageForm
            submitLabel="남기기"
            onSubmit={async (v) => {
              await messages.add(v);
            }}
          />
        </Card>
      )}

      {access.seesOnlyOwn && (
        <p className="flex items-start gap-2 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          <Lock size={18} className="mt-0.5 shrink-0" />
          '그룹에서만 보기'로 공유된 링크라서 다른 사람의 메시지는 보이지 않아요. 내 메시지만
          보여요.
        </p>
      )}
      {(err || messages.error != null) && <ErrorNote>{err ?? errorText(messages.error)}</ErrorNote>}

      <p className="text-sm text-muted" data-testid="message-count">
        메시지 {list.length}개
      </p>
      {list.length === 0 ? (
        <p className="py-6 text-center text-[15px] text-muted">첫 메시지를 남겨 주세요.</p>
      ) : (
        <div className="columns-2 gap-3 [&>*]:mb-3">
          {list.map((r) => (
            <MessageCard
              key={r.id}
              record={r}
              access={access}
              onSave={(v) => messages.update(r.id, v)}
              onDelete={() => {
                setErr(null);
                messages.remove(r.id).catch((e) => setErr(errorText(e)));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function StylePicker(props: { value: MessageStyle; onChange: (v: MessageStyle) => void }) {
  return (
    <fieldset className="flex gap-2">
      <legend className="sr-only">카드 색</legend>
      {MESSAGE_STYLES.map((s) => {
        const on = s === props.value;
        return (
          <label
            key={s}
            className={cn(
              "relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
              on ? "border-ink/60" : "border-transparent",
            )}
            style={{ background: MESSAGE_STYLE_UI[s].bg, color: MESSAGE_INK }}
          >
            <input
              type="radio"
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              aria-label={MESSAGE_STYLE_UI[s].label}
              checked={on}
              onChange={() => props.onChange(s)}
            />
            {on && <Check size={16} weight="bold" />}
          </label>
        );
      })}
    </fieldset>
  );
}

function MessageForm(props: {
  initial?: { text: string; style: MessageStyle };
  submitLabel: string;
  onSubmit: (v: { text: string; style: MessageStyle }) => Promise<void>;
  onCancel?: () => void;
}) {
  const [text, setText] = useState(props.initial?.text ?? "");
  const [style, setStyle] = useState<MessageStyle>(props.initial?.style ?? "yellow");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await props.onSubmit({ text: text.trim(), style });
      if (!props.initial) setText("");
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <Textarea
        aria-label={props.initial ? "메시지 고치기" : "메시지"}
        className="min-h-28 text-base"
        style={{ background: MESSAGE_STYLE_UI[style].bg, color: MESSAGE_INK }}
        value={text}
        maxLength={MESSAGE_MAX}
        placeholder="마음을 담아 한마디 남겨 주세요"
        onChange={(e) => setText(e.target.value)}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StylePicker value={style} onChange={setStyle} />
        <div className="flex gap-2">
          {props.onCancel && (
            <Button type="button" variant="secondary" size="sm" onClick={props.onCancel}>
              취소
            </Button>
          )}
          <Button type="submit" size="sm" disabled={busy || !text.trim()}>
            {props.submitLabel}
          </Button>
        </div>
      </div>
      {err && <ErrorNote>{err}</ErrorNote>}
    </form>
  );
}

function MessageCard(props: {
  record: AppRecord;
  access: Access;
  onSave: (v: { text: string; style: MessageStyle }) => Promise<unknown>;
  onDelete: () => void;
}) {
  const { record: r } = props;
  const m = messageOf(r);
  const [editing, setEditing] = useState(false);
  const canEdit = props.access.canUpdate(r, "text");
  const canDelete = props.access.canDelete(r);

  if (editing) {
    return (
      <div className="break-inside-avoid [column-span:all]">
        <Card>
          <MessageForm
            initial={m}
            submitLabel="저장"
            onCancel={() => setEditing(false)}
            onSubmit={async (v) => {
              await props.onSave(v);
              setEditing(false);
            }}
          />
        </Card>
      </div>
    );
  }

  return (
    <article
      className="break-inside-avoid rounded-lg p-3.5 shadow-sm"
      style={{ background: MESSAGE_STYLE_UI[m.style].bg, color: MESSAGE_INK }}
      data-testid="message-card"
    >
      <p className="whitespace-pre-line break-words text-[15px] leading-relaxed">{m.text}</p>
      <div className="mt-2 flex items-center gap-1 text-[13px]">
        <span className="min-w-0 flex-1 truncate font-semibold opacity-80">
          {r.author.name}
          {r.author.left && <span className="font-normal"> (나간 멤버)</span>}
          {r.mine && <span className="font-normal"> · 나</span>}
        </span>
        {canEdit && (
          <button
            type="button"
            aria-label="메시지 고치기"
            onClick={() => setEditing(true)}
            className="-my-1 inline-flex h-10 w-10 items-center justify-center rounded opacity-70 hover:bg-black/5"
          >
            <PencilSimple size={16} />
          </button>
        )}
        {canDelete && (
          <Confirm
            trigger={
              <button
                type="button"
                aria-label="메시지 지우기"
                className="-my-1 inline-flex h-10 w-10 items-center justify-center rounded opacity-70 hover:bg-black/5"
              >
                <Trash size={16} />
              </button>
            }
            title="이 메시지를 지울까요?"
            description="지운 메시지는 되돌릴 수 없어요."
            confirmLabel="지우기"
            danger
            onConfirm={props.onDelete}
          />
        )}
      </div>
    </article>
  );
}
