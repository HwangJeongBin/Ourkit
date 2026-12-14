import {
  TEMPLATE_CATEGORY_LABEL,
  type TemplateCategory,
  type TemplateSummary,
  templateLinkShareable,
} from "@ourkit/schema";
import {
  DotsThreeCircle,
  Heart,
  House,
  type Icon,
  LockSimple,
  UsersThree,
} from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { APP_TINT } from "../lib/app-tint";
import { cn } from "../lib/cn";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { Link } from "../router";

/**
 * 스토어 공통 부품(결정 2026-12-14): 분류 칩 색·아이콘, 앱 카드.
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

/** 2칸 격자에 놓는 앱 카드: 위는 테마 색 바탕의 큰 이모지, 아래는 이름·설명·분류 */
export function StoreCard(props: {
  template: TemplateSummary;
  to: string;
  onClick?: () => void;
  /** 분류 표시를 숨길 때(이미 한 분류만 보고 있을 때) */
  hideCategory?: boolean;
}) {
  const t = props.template;
  const uses = usesText(t.uses);
  return (
    <Link
      to={props.to}
      onClick={props.onClick}
      className="flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-surface shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:hover:translate-y-0"
    >
      <span
        className="relative flex h-[92px] items-center justify-center"
        style={{ background: templateTint(t) }}
      >
        <span aria-hidden className="text-[44px] leading-none drop-shadow-sm">
          {t.emoji}
        </span>
        {!templateLinkShareable(t) && <MemberOnlyBadge className="absolute left-2 top-2" />}
      </span>
      <span className="flex flex-1 flex-col p-3">
        <span className="line-clamp-1 text-[15px] font-bold">{t.name}</span>
        <span className="mt-0.5 line-clamp-2 text-[13px] leading-snug text-muted">
          {t.description}
        </span>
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

/** 가로로 넘겨 보는 큰 카드(스토어 '추천 앱') */
export function FeatureCard(props: { template: TemplateSummary; to: string; rank?: number }) {
  const t = props.template;
  const uses = usesText(t.uses);
  return (
    <Link
      to={props.to}
      className="flex h-full w-[248px] shrink-0 flex-col rounded-[24px] p-4 transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
      style={{ background: templateTint(t) }}
    >
      <span className="flex items-start justify-between">
        <span
          aria-hidden
          className="flex size-16 items-center justify-center rounded-[20px] bg-white/80 text-[36px] shadow-sm"
        >
          {t.emoji}
        </span>
        {!templateLinkShareable(t) && <MemberOnlyBadge />}
      </span>
      <span className="mt-4 line-clamp-1 text-[18px] font-bold">{t.name}</span>
      <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-[#5F5752]">
        {t.description}
      </span>
      <span className="mt-auto flex items-center gap-2 pt-3">
        <CategoryTag category={t.category} className="rounded-full bg-white/80 px-2 py-0.5" />
        {uses && <span className="text-[12px] text-[#5F5752]">{uses}</span>}
      </span>
    </Link>
  );
}

export function CardGrid(props: { children: ReactNode; label?: string }) {
  return (
    <ul aria-label={props.label} className="grid grid-cols-2 gap-3">
      {props.children}
    </ul>
  );
}
