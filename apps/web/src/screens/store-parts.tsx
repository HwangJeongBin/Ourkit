import {
  STORE_SORTS,
  STORE_SORT_LABEL,
  type StoreFilter,
  type StoreSort,
  TEMPLATE_CATEGORY_LABEL,
  type TemplateCategory,
  type TemplateSummary,
  storeItemIdOf,
  templateLinkShareable,
} from "@ourkit/schema";
import {
  DotsThreeCircle,
  GameController,
  Heart,
  House,
  type Icon,
  LockSimple,
  UsersThree,
} from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { APP_TINT } from "../lib/app-tint";
import { cn } from "../lib/cn";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { Link } from "../router";
import { CARD_COLS } from "../ui/page";

/**
 * 스토어 공통 부품(결정 2026-12-14): 분류 칩 색·아이콘, 앱 카드, 정렬.
 * 앱 카드는 스토어, 공간의 '새 앱 만들기', 홈 추천이 같이 씁니다.
 */
export const CATEGORY_ICON: Record<TemplateCategory, Icon> = {
  couple: Heart,
  friends: UsersThree,
  family: House,
  all: DotsThreeCircle,
};

export const CATEGORY_TINT: Record<TemplateCategory, { bg: string; fg: string }> = {
  couple: SPACE_KIND_TINT.couple,
  friends: SPACE_KIND_TINT.friends,
  family: SPACE_KIND_TINT.family,
  all: { bg: "bg-[#F3EBE1]", fg: "text-[#6B5E54]" },
};

/** 분류 칩 아래 한 줄 설명 */
export const CATEGORY_ABOUT: Record<TemplateCategory, string> = {
  couple: "둘이서 쌓아 가는 기록과 놀이",
  friends: "친구, 동아리, 스터디와 함께",
  family: "우리 집 살림과 가족 행사",
  all: "어느 공간에나 어울리거나, 따로 분류하기 어려운 앱",
};

/** 스토어 칩(분류 + '게임', 결정 2026-12-15)의 아이콘·색·설명 */
export const FILTER_ICON: Record<StoreFilter, Icon> = { ...CATEGORY_ICON, game: GameController };
export const FILTER_TINT: Record<StoreFilter, { bg: string; fg: string }> = {
  ...CATEGORY_TINT,
  game: { bg: "bg-[#E8EEFF]", fg: "text-[#3B5BDB]" },
};
export const FILTER_ABOUT: Record<StoreFilter, string> = {
  ...CATEGORY_ABOUT,
  game: "기록 겨루기, 한 폰 둘러앉기, 같이 고르기. 모여서 가볍게 즐기는 게임",
};

/** 카드·상세 위쪽 바탕색: 템플릿 테마 프리셋의 옅은 색 */
export function templateTint(t: Pick<TemplateSummary, "theme">): string {
  return APP_TINT[t.theme?.preset ?? "cream"] ?? APP_TINT.cream;
}

/** 이만큼 넘게 쓰이면 카드에 '○곳에서 써요'를 보여 줍니다(적을 때 숫자는 오히려 쓸쓸해 보여서). */
export const USES_SHOWN_FROM = 10;

export function usesText(uses: number | undefined): string | null {
  if (!uses || uses < USES_SHOWN_FROM) return null;
  return `${uses.toLocaleString("ko-KR")}곳에서 써요`;
}

export function CategoryTag(props: { category: TemplateCategory; className?: string }) {
  const I = CATEGORY_ICON[props.category];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[12px] font-semibold",
        CATEGORY_TINT[props.category].fg,
        props.className,
      )}
    >
      <I size={13} weight="fill" aria-hidden />
      {TEMPLATE_CATEGORY_LABEL[props.category]}
    </span>
  );
}

/** 멤버끼리만 쓰는 앱 표시(공개 공간·링크 공유 불가) */
export function MemberOnlyBadge(props: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full bg-white/85 px-2 py-0.5 text-[11px] font-semibold text-[#5F5752]",
        props.className,
      )}
    >
      <LockSimple size={11} weight="bold" aria-hidden />
      멤버끼리
    </span>
  );
}

/**
 * 앱 첫 화면 썸네일(결정 2026-12-14): 정적 파일 /thumbs/<id>.jpg, 360×520. DB 는 쓰지 않아요.
 * e2e/store-thumbs.spec.ts 로 다시 찍으면 THUMB_VER 를 올려 브라우저 캐시를 넘깁니다.
 */
export const THUMB_VER = 3;
export const THUMB_W = 360;
export const THUMB_H = 520;
export function thumbUrl(id: string): string {
  return `/thumbs/${id}.jpg?v=${THUMB_VER}`;
}

/**
 * 썸네일 주소. 사용자가 올린 앱(u-…)은 승인할 때 서버가 찍은 사진(t.thumb)만 쓰고,
 * 아직 없으면 null(이모지 카드). 기본 앱은 정적 파일.
 */
export function thumbSrc(t: Pick<TemplateSummary, "id" | "thumb">): string | null {
  if (t.thumb) return t.thumb;
  return storeItemIdOf(t.id) ? null : thumbUrl(t.id);
}

/** '민지 님이 만든 앱'. 기본 앱은 null */
export function creatorText(t: Pick<TemplateSummary, "creatorNick">): string | null {
  return t.creatorNick ? `${t.creatorNick} 님이 만든 앱` : null;
}

/** 썸네일 그림. 없거나 못 불러오면 fallback 을 보여 주고 onFail 을 불러요(새 템플릿을 아직 안 찍었을 때). */
export function AppThumb(props: {
  template: Pick<TemplateSummary, "id" | "thumb">;
  className?: string;
  fallback?: ReactNode;
  onFail?: () => void;
}) {
  const src = thumbSrc(props.template);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!src) props.onFail?.();
  }, [src, props.onFail]);
  if (failed || !src) return <>{props.fallback ?? null}</>;
  return (
    <img
      src={src}
      alt=""
      width={THUMB_W}
      height={THUMB_H}
      loading="lazy"
      decoding="async"
      onError={() => {
        setFailed(true);
        props.onFail?.();
      }}
      className={props.className}
    />
  );
}

/**
 * 2칸 격자에 놓는 앱 카드: 위는 테마 색 바탕에 앱 첫 화면이 살짝 올라온 모습과 이모지 아이콘,
 * 아래는 이름·설명·분류. 썸네일이 없으면 예전처럼 큰 이모지.
 */
export function StoreCard(props: {
  template: TemplateSummary;
  to: string;
  onClick?: () => void;
  /** 분류 표시를 숨길 때(이미 한 분류만 보고 있을 때) */
  hideCategory?: boolean;
}) {
  const t = props.template;
  const uses = usesText(t.uses);
  const by = creatorText(t);
  const src = thumbSrc(t);
  const [failed, setFailed] = useState(false);
  const thumb = src !== null && !failed;
  return (
    <Link
      to={props.to}
      onClick={props.onClick}
      className="group flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-surface shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:hover:translate-y-0"
    >
      <span
        className={cn(
          "relative flex items-end justify-center overflow-hidden",
          thumb ? "h-[128px] px-4 pt-4" : "h-[92px] items-center",
        )}
        style={{ background: templateTint(t) }}
      >
        {thumb ? (
          <img
            src={src}
            alt=""
            width={THUMB_W}
            height={THUMB_H}
            loading="lazy"
            decoding="async"
            onError={() => setFailed(true)}
            className="h-full w-full rounded-t-[12px] border-x-[3px] border-t-[3px] border-white object-cover object-top shadow-[0_2px_10px_rgb(41_37_36/0.14)] transition-transform duration-300 group-hover:-translate-y-1 motion-reduce:transition-none"
          />
        ) : (
          <span aria-hidden className="text-[44px] leading-none drop-shadow-sm">
            {t.emoji}
          </span>
        )}
        {!templateLinkShareable(t) && <MemberOnlyBadge className="absolute left-2 top-2" />}
      </span>
      <span className={cn("relative flex flex-1 flex-col p-3", thumb && "pt-6")}>
        {thumb && (
          <span
            aria-hidden
            className="absolute -top-5 left-3 flex size-10 items-center justify-center rounded-[13px] border border-line bg-white text-[22px] shadow-sm"
          >
            {t.emoji}
          </span>
        )}
        <span className="line-clamp-1 text-[15px] font-bold">{t.name}</span>
        <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">
          {t.description}
        </span>
        {by && <span className="mt-1 line-clamp-1 text-[12px] text-muted">{by}</span>}
        {(!props.hideCategory || uses) && (
          <span className="mt-auto flex items-center gap-2 pt-2">
            {!props.hideCategory && <CategoryTag category={t.category} />}
            {uses && <span className="text-[12px] text-muted">{uses}</span>}
          </span>
        )}
      </span>
    </Link>
  );
}

/** 불러오는 동안 카드 자리(결정 2026-12-14). 화면 읽기 도구에는 '불러오는 중'만 읽혀요. */
export function StoreGridSkeleton(props: { count?: number }) {
  return (
    <output aria-label="앱을 불러오는 중" className="block">
      <ul aria-hidden className={cn("grid gap-3", CARD_COLS)}>
        {Array.from({ length: props.count ?? 6 }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 모양만 같은 빈 자리
          <li key={i}>
            <CardSkeleton />
          </li>
        ))}
      </ul>
    </output>
  );
}

export function CardSkeleton() {
  return (
    <span className="flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-surface">
      <span className="block h-[128px] bg-[#F1EAE2] motion-safe:animate-pulse" />
      <span className="flex flex-col gap-2 p-3 pt-6">
        <span className="h-4 w-3/4 rounded-full bg-[#F1EAE2] motion-safe:animate-pulse" />
        <span className="h-3 w-full rounded-full bg-[#F5EFE8] motion-safe:animate-pulse" />
        <span className="h-3 w-2/3 rounded-full bg-[#F5EFE8] motion-safe:animate-pulse" />
      </span>
    </span>
  );
}

export function CardGrid(props: { children: ReactNode; label?: string }) {
  return (
    <ul aria-label={props.label} className={cn("grid gap-3", CARD_COLS)}>
      {props.children}
    </ul>
  );
}

/** 인기순·최신순·이름순: 작은 알약 묶음 */
export function SortControl(props: { current: StoreSort; onPick: (s: StoreSort) => void }) {
  return (
    <ul aria-label="정렬" className="flex shrink-0 gap-0.5 rounded-full bg-ink/[0.06] p-1">
      {STORE_SORTS.map((x) => {
        const on = x === props.current;
        return (
          <li key={x}>
            <button
              type="button"
              aria-pressed={on}
              onClick={() => props.onPick(x)}
              className={cn(
                "h-8 rounded-full px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                on ? "bg-surface text-ink shadow-sm" : "text-muted hover:text-ink",
              )}
            >
              {STORE_SORT_LABEL[x]}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
