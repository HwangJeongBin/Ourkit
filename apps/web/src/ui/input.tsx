// shadcn/ui Input·Textarea(MIT)를 바탕으로 고친 컴포넌트입니다.
import { type InputHTMLAttributes, type TextareaHTMLAttributes, forwardRef } from "react";
import { cn } from "../lib/cn";

const field =
  "w-full rounded-md border border-line bg-surface px-3 text-[15px] text-ink placeholder:text-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input ref={ref} className={cn(field, "h-11", className)} {...props} />
  ),
);
Input.displayName = "Input";

export const Textarea = forwardRef<
  HTMLTextAreaElement,
  TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea ref={ref} className={cn(field, "min-h-24 resize-none py-2.5", className)} {...props} />
));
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
