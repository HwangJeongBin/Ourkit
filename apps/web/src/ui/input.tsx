// shadcn/ui Input·Textarea(MIT)를 바탕으로 고친 컴포넌트입니다.
import {
  type InputHTMLAttributes,
  type TextareaHTMLAttributes,
  forwardRef,
  useCallback,
  useLayoutEffect,
  useRef,
} from "react";
import { cn } from "../lib/cn";

const field =
  "w-full rounded-md border border-line bg-surface px-3 text-[15px] text-ink placeholder:text-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(field, "h-11", className)} {...props} />
  ),
);
Input.displayName = "Input";

/** autoGrow: 내용 줄 수에 맞춰 높이가 늘어남(한 줄짜리 문제 칸 등에서 둘째 줄이 잘리지 않게). */
export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement> & { autoGrow?: boolean }
>(({ className, autoGrow, ...props }, ref) => {
  const inner = useRef<HTMLTextAreaElement | null>(null);
  const setRef = useCallback(
    (el: HTMLTextAreaElement | null) => {
      inner.current = el;
      if (typeof ref === "function") ref(el);
      else if (ref) ref.current = el;
    },
    [ref],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: 값이 바뀔 때마다 높이를 다시 잼
  useLayoutEffect(() => {
    const el = inner.current;
    if (!autoGrow || !el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`; // +2: 위아래 테두리
  }, [autoGrow, props.value]);
  return (
    <textarea
      ref={setRef}
      className={cn(field, "min-h-24 resize-none py-2.5", autoGrow && "overflow-hidden", className)}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export function Label(props: { htmlFor?: string; children: React.ReactNode; className?: string }) {
  return (
    <label
      htmlFor={props.htmlFor}
      className={cn("mb-1.5 block text-sm font-semibold text-ink", props.className)}
    >
      {props.children}
    </label>
  );
}
