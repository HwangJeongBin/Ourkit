import { type AppTheme, DEFAULT_THEME } from "@ourkit/schema";
import { THEMES } from "@ourkit/tokens";
import { Check } from "@phosphor-icons/react";
import { APP_TINT } from "../lib/app-tint";
import { cn } from "../lib/cn";
import { Input } from "../ui/input";

/** 직접 만든 앱에 어울리는 아이콘 이모지(6칸 × 3줄) */
export const APP_ICON_EMOJIS = [
  "✨",
  "🎮",
  "🗳️",
  "🧠",
  "📝",
  "✅",
  "📅",
  "🎁",
  "🎉",
  "💌",
  "💬",
  "📸",
  "🎵",
  "🍽️",
  "🏆",
  "🎲",
  "💞",
  "🐰",
] as const;

/** 아이콘 색으로 고를 수 있는 테마(어두운 밤 테마는 아이콘 바탕으로 어색해 뺌) */
const ICON_PRESETS = THEMES.filter((t) => t.id !== "night");

/** 이름·설명 낱말로 고른 첫 아이콘. 고르지 않아도 앱마다 다른 아이콘이 되게. */
const GUESS: [RegExp, string][] = [
  [/투표|골라|고르|선택/, "🗳️"],
  [/퀴즈|문제|테스트|맞히|맞춰/, "🧠"],
  [/게임|놀이|룰렛|뽑기|사다리/, "🎮"],
  [/일정|달력|캘린더|약속|d-?day|기념일/i, "📅"],
  [/메뉴|음식|맛집|밥|요리|저녁|점심/, "🍽️"],
  [/사진|앨범|갤러리/, "📸"],
  [/노래|음악|플레이리스트/, "🎵"],
  [/할 ?일|체크|목록|리스트|장보기/, "✅"],
  [/편지|롤링|메시지|응원/, "💌"],
  [/생일|파티|축하/, "🎉"],
  [/선물|마니또/, "🎁"],
  [/질문|답|대화|채팅/, "💬"],
  [/순위|랭킹|점수|대회/, "🏆"],
  [/주사위|랜덤|운세/, "🎲"],
  [/메모|기록|일기|노트/, "📝"],
  [/커플|연인|사랑/, "💞"],
];

export function guessAppIcon(text: string): AppTheme {
  const emoji = GUESS.find(([re]) => re.test(text))?.[1] ?? "✨";
  let h = 0;
  for (const ch of text) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  const preset = ICON_PRESETS[h % ICON_PRESETS.length]?.id ?? DEFAULT_THEME.preset;
  return { ...DEFAULT_THEME, emoji, preset };
}

/** 앱 아이콘 고르기: 이모지 + 바탕색. 공간 화면의 앱 아이콘으로 보입니다. */
export function AppIconPicker(props: { value: AppTheme; onChange: (v: AppTheme) => void }) {
  const v = props.value;
  const inList = (APP_ICON_EMOJIS as readonly string[]).includes(v.emoji);
  return (
    <fieldset className="space-y-3">
      <legend className="sr-only">앱 아이콘</legend>
      <div className="flex items-center gap-3">
        <span
          data-testid="app-icon-preview"
          aria-hidden
          className="flex size-[52px] shrink-0 items-center justify-center rounded-[17px] text-[27px]"
          style={{ background: APP_TINT[v.preset] }}
        >
          {v.emoji}
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-semibold">아이콘</span>
          <span className="block text-[13px] text-muted">공간에서 앱 이름 옆에 보여요.</span>
        </span>
      </div>
      <div className="grid grid-cols-6 gap-1.5">
        {APP_ICON_EMOJIS.map((e) => (
          <button
            key={e}
            type="button"
            aria-label={`아이콘 ${e}`}
            aria-pressed={v.emoji === e}
            onClick={() => props.onChange({ ...v, emoji: e })}
            className={cn(
              "flex h-11 items-center justify-center rounded-[12px] border text-[22px] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              v.emoji === e ? "border-accent bg-accent/10" : "border-line bg-surface",
            )}
          >
            {e}
          </button>
        ))}
      </div>
      <Input
        aria-label="다른 이모지 직접 넣기"
        placeholder="다른 이모지 직접 넣기"
        maxLength={16}
        value={inList ? "" : v.emoji}
        onChange={(e) => props.onChange({ ...v, emoji: e.target.value.trim() || "✨" })}
      />
      <div className="flex flex-wrap gap-2">
        {ICON_PRESETS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-label={`${t.name} 색`}
            aria-pressed={v.preset === t.id}
            onClick={() => props.onChange({ ...v, preset: t.id })}
            className={cn(
              "flex size-9 items-center justify-center rounded-full border-2 text-ink transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              v.preset === t.id ? "border-ink" : "border-line",
            )}
            style={{ background: APP_TINT[t.id] }}
          >
            {v.preset === t.id && <Check size={16} weight="bold" />}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
