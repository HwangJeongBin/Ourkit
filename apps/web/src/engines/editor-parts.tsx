import { APP_TITLE_MAX } from "@ourkit/schema";
import { Plus } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Input, Label, Textarea } from "../ui/input";

/** 모든 엔진 편집기에 공통인 제목·안내 문구 */
export function TitleIntro(props: {
  title: string;
  intro: string;
  onTitle: (v: string) => void;
  onIntro: (v: string) => void;
}) {
  return (
    <>
      <section>
        <Label htmlFor="title">제목</Label>
        <Input
          id="title"
          value={props.title}
          maxLength={APP_TITLE_MAX}
          onChange={(e) => props.onTitle(e.target.value)}
        />
      </section>
      <section>
        <Label htmlFor="intro">안내 문구</Label>
        <Textarea
          id="intro"
          value={props.intro}
          maxLength={300}
          placeholder="참여하는 사람에게 보여 줄 한두 줄"
          onChange={(e) => props.onIntro(e.target.value)}
        />
      </section>
    </>
  );
}

export function SectionHead(props: { title: string; count?: number; max?: number }) {
  return (
    <div className="mb-1.5 flex items-baseline justify-between">
      <span className="text-sm font-semibold">{props.title}</span>
      {props.max !== undefined && (
        <span className="text-xs text-muted">
          {props.count} / {props.max}
        </span>
      )}
    </div>
  );
}

export function AddRowButton(props: {
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      className="mt-2 flex h-11 w-full items-center justify-center gap-1.5 rounded-md border border-dashed border-line text-[15px] font-semibold text-muted hover:bg-surface disabled:opacity-50"
    >
      <Plus size={18} /> {props.children}
    </button>
  );
}

export function IconBtn(props: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
      className="inline-flex h-[22px] w-9 items-center justify-center rounded text-muted hover:bg-ink/5 disabled:opacity-30 [&:only-child]:h-11"
    >
      {props.children}
    </button>
  );
}

export function Note(props: { children: ReactNode }) {
  return <p className="rounded-md bg-accent/10 px-3 py-2 text-sm text-ink">{props.children}</p>;
}

/** 배열에서 i 번째를 d 만큼 옮긴 새 배열 */
export function moveItem<T>(list: readonly T[], i: number, d: -1 | 1): T[] {
  const next = [...list];
  const [x] = next.splice(i, 1);
  if (x !== undefined) next.splice(i + d, 0, x);
  return next;
}

/** 제목 검사 + 스키마 검사의 첫 메시지 */
export function firstProblem(
  title: string,
  checks: readonly (string | false | null | undefined)[],
  parsed: { success: boolean; error?: { issues: { message: string }[] } },
): string | null {
  if (!title.trim()) return "제목을 써 주세요.";
  const c = checks.find((x) => typeof x === "string");
  if (c) return c;
  return parsed.success ? null : (parsed.error?.issues[0]?.message ?? "설정을 확인해 주세요.");
}
