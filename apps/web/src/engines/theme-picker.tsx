import type { AppTheme } from "@ourkit/schema";
import { ACCENTS, EMOJI_CHOICES, THEMES } from "@ourkit/tokens";
import { Check } from "@phosphor-icons/react";
import { cn } from "../lib/cn";
import { Input } from "../ui/input";

/** 디자인: 대표 이모지 + 테마 프리셋 + 강조색. 색은 목록에서만 고릅니다(임의 CSS 값 없음). */
export function ThemePicker(props: { value: AppTheme; onChange: (v: AppTheme) => void }) {
  const v = props.value;
  return (
    <section className="space-y-5">
      <div>
        <p className="mb-1.5 text-sm font-semibold">대표 이모지</p>
        <div className="grid grid-cols-6 gap-1.5">
          {EMOJI_CHOICES.map((e) => (
            <button
              key={e}
              type="button"
              aria-label={`이모지 ${e}`}
              aria-pressed={v.emoji === e}
              onClick={() => props.onChange({ ...v, emoji: e })}
              className={cn(
                "flex h-11 items-center justify-center rounded-md border text-2xl",
                v.emoji === e ? "border-accent bg-accent/10" : "border-line bg-surface",
              )}
            >
              {e}
            </button>
          ))}
        </div>
        <Input
          aria-label="이모지 직접 입력"
          className="mt-1.5"
          placeholder="직접 입력"
          maxLength={16}
          value={EMOJI_CHOICES.includes(v.emoji as (typeof EMOJI_CHOICES)[number]) ? "" : v.emoji}
          onChange={(e) => props.onChange({ ...v, emoji: e.target.value.trim() || "✨" })}
        />
      </div>
      <div>
        <p className="mb-1.5 text-sm font-semibold">테마</p>
        <div className="grid grid-cols-4 gap-2">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={v.preset === t.id}
              onClick={() => props.onChange({ ...v, preset: t.id })}
              className="flex flex-col items-center gap-1 text-xs"
            >
              <span
                className={cn(
                  "flex h-12 w-full items-center justify-center rounded-md border-2",
                  v.preset === t.id ? "border-accent" : "border-transparent",
                )}
                style={{ background: `rgb(${t.bg})`, color: `rgb(${t.text})` }}
              >
                <span
                  className="h-5 w-8 rounded"
                  style={{ background: `rgb(${t.surface})`, border: `1px solid rgb(${t.line})` }}
                />
              </span>
              {t.name}
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-1.5 text-sm font-semibold">강조색</p>
        {/* 8개가 한 줄에 들어가도록 폭에 맞춰 원 크기를 줄임(작은 휴대폰에서 1개만 넘어가던 문제) */}
        <div className="grid max-w-sm grid-cols-8 gap-2">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-label={a.name}
              aria-pressed={v.accent === a.id}
              onClick={() => props.onChange({ ...v, accent: a.id })}
              className="flex aspect-square w-full items-center justify-center rounded-full text-white"
              style={{ background: `rgb(${a.rgb})` }}
            >
              {v.accent === a.id && <Check size={18} weight="bold" />}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
