import { cn } from "../lib/cn";

/** 여러 선택지 중 하나(라디오 카드). 설명이 있으면 아래에 작게 보여 줍니다. */
export function Choice<T extends string>(props: {
  name: string;
  /** 아직 고르지 않았으면 null */
  value: T | null;
  options: readonly { value: T; label: string; hint?: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="grid gap-2" disabled={props.disabled}>
      <legend className="sr-only">{props.name}</legend>
      {props.options.map((o) => {
        const on = o.value === props.value;
        return (
          <label
            key={o.value}
            className={cn(
              "cursor-pointer rounded-md border px-3 py-2.5 transition has-[:disabled]:cursor-default has-[:disabled]:opacity-60 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
              on ? "border-accent bg-accent/10" : "border-line bg-surface hover:bg-bg",
            )}
          >
            <input
              type="radio"
              className="sr-only"
              name={props.name}
              value={o.value}
              checked={on}
              onChange={() => props.onChange(o.value)}
            />
            <span className="flex items-center gap-2 text-[15px] font-semibold">
              <span
                aria-hidden
                className={cn(
                  "inline-block h-4 w-4 rounded-full border-2",
                  on ? "border-accent bg-accent shadow-[inset_0_0_0_2px_white]" : "border-line",
                )}
              />
              {o.label}
            </span>
            {o.hint && <span className="mt-0.5 block pl-6 text-sm text-muted">{o.hint}</span>}
          </label>
        );
      })}
    </fieldset>
  );
}
