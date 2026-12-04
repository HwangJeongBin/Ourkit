import { type AppRecord, CHECKLIST_ITEM_MAX, ChecklistConfig } from "@ourkit/schema";
import { Check, Eye, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import { type FormEvent, useMemo, useState } from "react";
import { cn } from "../../lib/cn";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { Confirm } from "../../ui/confirm";
import { Input } from "../../ui/input";
import { ErrorNote, Loading } from "../../ui/page";
import { accessFor } from "../access";
import type { RunnerProps } from "../types";
import { useCollection } from "../use-collection";
import { itemOf, splitItems } from "./logic";

type Access = ReturnType<typeof accessFor>;

/** 체크리스트 엔진. 함께 항목을 추가하고 체크합니다. 누가 체크했는지 보입니다. */
export function ChecklistRunner(props: RunnerProps) {
  const parsed = useMemo(() => ChecklistConfig.safeParse(props.config), [props.config]);
  const items = useCollection(props.data, "items");
  const access = accessFor("checklist", "items", props.viewer);
  const [err, setErr] = useState<string | null>(null);

  if (!parsed.success) return <ErrorNote>설정을 읽을 수 없어요.</ErrorNote>;
  const config = parsed.data;
  if (items.records === null) {
    return items.error ? <ErrorNote>{errorText(items.error)}</ErrorNote> : <Loading />;
  }
  const { open, done } = splitItems(items.records);
  const total = items.records.length;
  const viewOnly = !access.canAdd && !items.records.some((r) => access.canUpdate(r, "done"));
  const act = (p: Promise<unknown>) => {
    setErr(null);
    p.catch((e) => setErr(errorText(e)));
  };
  const row = (r: AppRecord) => (
    <ItemRow
      key={r.id}
      record={r}
      access={access}
      onToggle={(v) => items.update(r.id, { done: v })}
      onRename={(text) => items.update(r.id, { text })}
      onDelete={() => act(items.remove(r.id))}
    />
  );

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

      <div>
        <div className="mb-1.5 flex justify-between text-sm">
          <span className="font-semibold">진행률</span>
          <span className="text-muted" data-testid="checklist-progress">
            {done.length} / {total} 완료
          </span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-ink/10" aria-hidden>
          <div
            className="h-full rounded-full bg-accent transition-all"
            style={{ width: total ? `${(done.length / total) * 100}%` : 0 }}
          />
        </div>
      </div>

      {viewOnly && props.viewer.kind === "participant" && (
        <p className="flex items-center gap-2 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          <Eye size={18} className="shrink-0" /> 보기만 할 수 있는 링크예요.
        </p>
      )}
      {access.canAdd && <AddForm onAdd={(text) => items.add({ text })} />}
      {(err || items.error != null) && <ErrorNote>{err ?? errorText(items.error)}</ErrorNote>}

      {total === 0 ? (
        <p className="py-10 text-center text-muted">아직 항목이 없어요.</p>
      ) : (
        <>
          <ul className="space-y-2">{open.map(row)}</ul>
          {done.length > 0 && (
            <section>
              <h2 className="mb-2 mt-6 font-sans text-sm font-semibold text-muted">
                완료 {done.length}
              </h2>
              <ul className="space-y-2">{done.map(row)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function AddForm(props: { onAdd: (text: string) => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    setErr(null);
    try {
      await props.onAdd(t);
      setText("");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <div className="flex gap-2">
        <Input
          aria-label="새 항목"
          placeholder="새 항목"
          value={text}
          maxLength={CHECKLIST_ITEM_MAX}
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" disabled={busy || !text.trim()} aria-label="항목 추가">
          <Plus size={18} weight="bold" /> 추가
        </Button>
      </div>
      {err && (
        <div className="mt-2">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
    </form>
  );
}

function ItemRow(props: {
  record: AppRecord;
  access: Access;
  onToggle: (done: boolean) => Promise<unknown>;
  onRename: (text: string) => Promise<unknown>;
  onDelete: () => void;
}) {
  const { record: r, access } = props;
  const item = itemOf(r);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // 서버 응답(수백 ms)을 기다리지 않고 바로 체크 표시. 실패하면 원래대로 돌아갑니다.
  const [optimistic, setOptimistic] = useState<boolean | null>(null);
  const done = optimistic ?? item.done;
  const canCheck = access.canUpdate(r, "done");
  const canRename = access.canUpdate(r, "text");

  const run = async (p: () => Promise<unknown>) => {
    setBusy(true);
    setErr(null);
    try {
      await p();
      return true;
    } catch (e) {
      setErr(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (editing !== null) {
    const save = async (e: FormEvent) => {
      e.preventDefault();
      const t = editing.trim();
      if (!t || t === item.text) return setEditing(null);
      if (await run(() => props.onRename(t))) setEditing(null);
    };
    return (
      <li className="rounded-md border border-line bg-surface p-2">
        <form onSubmit={save} className="flex gap-2">
          <Input
            aria-label="항목 고치기"
            value={editing}
            maxLength={CHECKLIST_ITEM_MAX}
            autoFocus
            onChange={(e) => setEditing(e.target.value)}
          />
          <Button type="submit" size="sm" className="h-11" disabled={busy}>
            저장
          </Button>
          <Button variant="ghost" size="sm" className="h-11" onClick={() => setEditing(null)}>
            취소
          </Button>
        </form>
        {err && <ErrorNote>{err}</ErrorNote>}
      </li>
    );
  }

  return (
    <li
      className="flex flex-wrap items-center gap-1 rounded-md border border-line bg-surface py-1 pl-1 pr-1.5"
      data-testid="checklist-item"
    >
      <label className="relative flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded px-2 has-[:disabled]:cursor-default has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40">
        <input
          type="checkbox"
          // 행 전체를 덮는 투명한 실제 체크박스(눌리는 곳 = 보이는 곳)
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
          checked={done}
          disabled={!canCheck || busy}
          onChange={() => {
            setOptimistic(!done);
            void run(() => props.onToggle(!done)).finally(() => setOptimistic(null));
          }}
        />
        <span
          aria-hidden
          className={cn(
            "flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2 transition",
            done ? "border-accent bg-accent text-white" : "border-line bg-bg",
            !canCheck && "opacity-60",
          )}
        >
          {done && <Check size={16} weight="bold" />}
        </span>
        <span className="min-w-0 py-1.5">
          <span
            className={cn("block break-words text-[15px]", done && "text-muted line-through")}
          >
            {item.text}
          </span>
          {item.done && item.checkedBy && (
            <span className="block text-xs text-muted">{item.checkedBy} 님이 체크</span>
          )}
        </span>
      </label>
      {canRename && (
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${item.text} 고치기`}
          onClick={() => setEditing(item.text)}
        >
          <PencilSimple size={18} />
        </Button>
      )}
      {access.canDelete(r) && (
        <Confirm
          trigger={
            <Button variant="ghost" size="icon" aria-label={`${item.text} 지우기`}>
              <Trash size={18} />
            </Button>
          }
          title="이 항목을 지울까요?"
          description="지운 항목은 되돌릴 수 없어요."
          confirmLabel="지우기"
          danger
          onConfirm={props.onDelete}
        />
      )}
      {err && (
        <div className="basis-full px-1 pb-1">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
    </li>
  );
}
