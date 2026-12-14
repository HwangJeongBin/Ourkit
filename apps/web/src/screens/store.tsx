import {
  type Me,
  STORE_CATEGORIES,
  STORE_SORTS,
  STORE_SORT_LABEL,
  type Space,
  type StoreSort,
  TEMPLATE_CATEGORY_LABEL,
  type TemplateCategory,
  type TemplateSummary,
  byUses,
  sortTemplates,
  templateFitsSpace,
} from "@ourkit/schema";
import { CaretRight, type Icon, LinkSimple, PencilSimple, Sparkle } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Card } from "../ui/card";
import { ErrorNote, Page, TopBar } from "../ui/page";
import { TabBar } from "../ui/tab-bar";
import {
  AppThumb,
  CATEGORY_ABOUT,
  CATEGORY_ICON,
  CATEGORY_TINT,
  CardGrid,
  CategoryTag,
  StoreCard,
  StoreGridSkeleton,
  templateTint,
} from "./store-parts";

/** 스토어 주소. space 가 있으면 그 공간에 넣을 앱을 고르는 중이라 계속 이어 붙입니다. */
export function storeUrl(opts: {
  category?: TemplateCategory | null;
  sort?: StoreSort;
  spaceId?: string | null;
}) {
  const q = new URLSearchParams();
  if (opts.category) q.set("cat", opts.category);
  if (opts.sort && opts.sort !== "popular") q.set("sort", opts.sort);
  if (opts.spaceId) q.set("space", opts.spaceId);
  const s = q.toString();
  return s ? `/store?${s}` : "/store";
}

export function storeItemUrl(id: string, spaceId: string | null) {
  return spaceId ? `/store/${id}?space=${encodeURIComponent(spaceId)}` : `/store/${id}`;
}

/** 오늘 날짜(이 기기 기준)로 고르는 '오늘의 추천'. 하루 동안은 같은 앱. */
function todayIndex(n: number): number {
  const d = new Date();
  const day = Math.floor((d.getTime() - d.getTimezoneOffset() * 60_000) / 86_400_000);
  return n > 0 ? day % n : 0;
}

/**
 * 스토어(결정 2026-12-14): 로그인 없이 둘러보고, 가져오기만 로그인.
 * 머리(앱 이모지 콜라주) → 분류 칩(전체·커플·친구·모임·가족·기타) → 오늘의 추천(전체일 때) → 정렬(인기·최신·이름)한 2칸 격자.
 * 공간에서 '스토어에서 더 보기'로 오면 그 공간 이름을 위에 띄우고, 공개 공간이면 넣을 수 있는 앱만 보여 줍니다.
 */
export function StoreScreen(props: {
  category: TemplateCategory | null;
  sort: StoreSort;
  spaceId: string | null;
  me: Me | null;
}) {
  const [list, setList] = useState<TemplateSummary[] | null>(null);
  const [space, setSpace] = useState<Space | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { category, sort, spaceId } = props;
  const loggedIn = props.me !== null;

  useEffect(() => {
    api.templates
      .list()
      .then((r) => setList(r.templates))
      .catch((e) => setErr(errorText(e)));
  }, []);
  useEffect(() => {
    if (!spaceId || !loggedIn) return;
    api.spaces
      .get(spaceId)
      .then(setSpace)
      .catch(() => {});
  }, [spaceId, loggedIn]);

  // 분류마다 한 번만 기록(StrictMode 두 번 실행에도)
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    const c = category ?? "all_list";
    if (viewed.current === c) return;
    viewed.current = c;
    track({ name: "store_view", props: { category: c } });
  }, [category]);

  const go = (next: { category?: TemplateCategory | null; sort?: StoreSort }) =>
    navigate(
      storeUrl({
        category: next.category === undefined ? category : next.category,
        sort: next.sort ?? sort,
        spaceId,
      }),
      { replace: true },
    );

  const fits = list ? list.filter((t) => !space || templateFitsSpace(t, space.kind)) : [];
  const shown = sortTemplates(category ? fits.filter((t) => t.category === category) : fits, sort);
  const today = fits.length > 0 ? fits[todayIndex(fits.length)] : null;
  const itemUrl = (t: TemplateSummary) => storeItemUrl(t.id, spaceId);

  return (
    <Page>
      {spaceId ? (
        <>
          <TopBar back={`/s/${spaceId}/new`} title="스토어" />
          {space && <SpaceBanner space={space} />}
        </>
      ) : (
        <>
          <header className="flex h-14 items-center">
            <span className="font-display text-2xl">Ourkit</span>
          </header>
          <StoreHero picks={byUses(list ?? []).slice(0, 4)} />
        </>
      )}

      <CategoryChips current={category} onPick={(c) => go({ category: c })} />

      {err && (
        <div className="mt-4">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      {!err && (
        <>
          {category ? (
            <CategoryBanner category={category} />
          ) : today ? (
            <TodayPick template={today} to={itemUrl(today)} />
          ) : (
            list === null && <TodayPickSkeleton />
          )}
          <section aria-labelledby="store-list" className="mt-7">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 id="store-list" className="text-[19px]">
                {category ? `${TEMPLATE_CATEGORY_LABEL[category]} 앱` : "모든 앱"}
              </h2>
              <SortControl current={sort} onPick={(x) => go({ sort: x })} />
            </div>
            {list === null && <StoreGridSkeleton />}
            <CardGrid>
              {shown.map((t) => (
                <li key={t.id}>
                  <StoreCard template={t} to={itemUrl(t)} hideCategory={category !== null} />
                </li>
              ))}
            </CardGrid>
          </section>
        </>
      )}

      {loggedIn && list !== null && (
        <Link
          to={`/me/feedback?type=template${spaceId ? `&space=${spaceId}` : ""}`}
          className="mt-8 block"
        >
          <Card className="flex items-center gap-3 border-dashed hover:bg-bg">
            <span className="text-3xl" aria-hidden>
              💌
            </span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold">원하는 앱이 없나요?</span>
              <span className="mt-0.5 block text-sm text-muted">
                알려 주시면 만들어 볼게요. 스토어의 앱은 계속 늘어나요.
              </span>
            </span>
            <CaretRight size={18} className="text-muted" />
          </Card>
        </Link>
      )}
      {!spaceId && <TabBar current="store" />}
    </Page>
  );
}

/** 콜라주 자리: 오른쪽 위에 기울여 흩어 놓은 앱 아이콘 네 개 */
const COLLAGE = [
  { top: 18, right: 18, size: 62, rotate: 8, delay: "0s" },
  { top: 14, right: 96, size: 40, rotate: -14, delay: "1.2s" },
  { top: 70, right: 88, size: 48, rotate: -9, delay: "0.6s" },
  { top: 92, right: 14, size: 50, rotate: -4, delay: "1.8s" },
] as const;

/** 스토어 머리: 따뜻한 그라데이션 위에 제목과 인기 앱 아이콘 콜라주 */
function StoreHero(props: { picks: TemplateSummary[] }) {
  return (
    <section
      aria-labelledby="store-title"
      className="relative mt-2 overflow-hidden rounded-[28px] px-5 pb-5 pt-6"
      style={{ background: "linear-gradient(140deg, #FFE9DC 0%, #FDE8EE 52%, #ECE6FF 100%)" }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -left-10 -top-12 size-40 rounded-full bg-white/40 blur-2xl"
      />
      <p className="relative text-[13px] font-semibold text-accent">우리끼리 쓰는 작은 앱들</p>
      <h1 id="store-title" className="relative mt-1 text-[34px] leading-none">
        스토어
      </h1>
      <p className="relative mt-3 max-w-[11rem] text-[14px] leading-snug text-[#5F5752]">
        마음에 드는 앱을 골라
        <br />
        우리 공간에 가져가요
      </p>
      <ul className="relative mt-4 flex gap-1.5" aria-label="스토어 앱은">
        <HeroPill icon={PencilSimple}>우리에게 맞게 바꿔요</HeroPill>
        <HeroPill icon={LinkSimple}>링크로 함께</HeroPill>
      </ul>
      {COLLAGE.map((c, i) => {
        const t = props.picks[i];
        return (
          <span
            key={c.delay}
            aria-hidden
            className="absolute"
            style={{ top: c.top, right: c.right, transform: `rotate(${c.rotate}deg)` }}
          >
            <span
              className="flex items-center justify-center rounded-[30%] border-[3px] border-white shadow-[0_6px_16px_rgba(70,40,30,0.12)] motion-safe:animate-[ok-float_3.6s_ease-in-out_infinite_alternate]"
              style={{
                width: c.size,
                height: c.size,
                fontSize: Math.round(c.size * 0.52),
                background: t ? templateTint(t) : "rgb(255 255 255 / 0.55)",
                animationDelay: c.delay,
              }}
            >
              {t?.emoji}
            </span>
          </span>
        );
      })}
    </section>
  );
}

function HeroPill(props: { icon: Icon; children: ReactNode }) {
  const I = props.icon;
  return (
    <li className="inline-flex items-center gap-1 rounded-full bg-white/75 px-2.5 py-1 text-[12px] font-semibold text-[#5F5752]">
      <I size={13} weight="bold" aria-hidden />
      {props.children}
    </li>
  );
}

/** 전체 보기 맨 위: 날마다 바뀌는 앱 하나를 크게 */
function TodayPickSkeleton() {
  return (
    <div aria-hidden className="mt-5">
      <span className="mb-3 block h-6 w-28 rounded-full bg-[#F1EAE2] motion-safe:animate-pulse" />
      <span className="block h-[168px] rounded-[24px] bg-[#F1EAE2] motion-safe:animate-pulse" />
    </div>
  );
}

function TodayPick(props: { template: TemplateSummary; to: string }) {
  const t = props.template;
  return (
    <section aria-labelledby="store-today" className="mt-5">
      <h2 id="store-today" className="mb-3 flex items-center gap-1.5 text-[19px]">
        <Sparkle size={18} weight="fill" className="text-accent" aria-hidden />
        오늘의 추천
      </h2>
      <Link
        to={props.to}
        className="group relative flex min-h-[168px] overflow-hidden rounded-[24px] transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        style={{ background: templateTint(t) }}
      >
        <span className="relative flex min-w-0 flex-1 flex-col p-4 pr-2">
          <span className="flex items-center gap-2">
            <span
              aria-hidden
              className="flex size-11 shrink-0 items-center justify-center rounded-[14px] bg-white/90 text-[26px] shadow-sm"
            >
              {t.emoji}
            </span>
            <CategoryTag category={t.category} className="rounded-full bg-white/80 px-2 py-0.5" />
          </span>
          <span className="mt-2.5 line-clamp-1 block text-[18px] font-bold">{t.name}</span>
          <span className="mt-0.5 line-clamp-2 block text-[13px] leading-snug text-[#5F5752]">
            {t.description}
          </span>
          <span className="mt-auto inline-flex items-center gap-0.5 pt-3 text-[13px] font-semibold text-ink">
            자세히 보기 <CaretRight size={14} weight="bold" aria-hidden />
          </span>
        </span>
        <span aria-hidden className="relative w-[112px] shrink-0">
          <AppThumb
            id={t.id}
            className="absolute -bottom-6 left-0 w-[104px] rotate-[5deg] rounded-[14px] border-[3px] border-white shadow-[0_6px_18px_rgb(41_37_36/0.16)] transition-transform duration-300 group-hover:rotate-[3deg] motion-reduce:transition-none"
            fallback={
              <span className="absolute -bottom-6 -right-4 rotate-12 text-[110px] leading-none opacity-[0.14]">
                {t.emoji}
              </span>
            }
          />
        </span>
      </Link>
    </section>
  );
}

/** 분류를 골랐을 때 맨 위: 분류 색 바탕에 아이콘과 한 줄 설명 */
function CategoryBanner(props: { category: TemplateCategory }) {
  const I = CATEGORY_ICON[props.category];
  const tint = CATEGORY_TINT[props.category];
  return (
    <div className={cn("mt-5 flex items-center gap-3 rounded-[22px] p-4", tint.bg)}>
      <span
        aria-hidden
        className={cn(
          "flex size-12 shrink-0 items-center justify-center rounded-[16px] bg-white shadow-sm",
          tint.fg,
        )}
      >
        <I size={24} weight="fill" />
      </span>
      <span className="min-w-0">
        <span className="block text-[17px] font-bold">
          {TEMPLATE_CATEGORY_LABEL[props.category]}
        </span>
        <span className="block text-[13px] leading-snug text-[#5F5752]">
          {CATEGORY_ABOUT[props.category]}
        </span>
      </span>
    </div>
  );
}

/** 인기순·최신순·이름순: 작은 알약 묶음 */
function SortControl(props: { current: StoreSort; onPick: (s: StoreSort) => void }) {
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

function SpaceBanner(props: { space: Space }) {
  const I = SPACE_KIND_ICON[props.space.kind];
  const tint = SPACE_KIND_TINT[props.space.kind];
  return (
    <div className={cn("flex items-center gap-3 rounded-[20px] p-3.5", tint.bg)}>
      <span
        aria-hidden
        className={cn(
          "flex size-10 shrink-0 items-center justify-center rounded-full bg-white",
          tint.fg,
        )}
      >
        <I size={20} weight="fill" />
      </span>
      <span className="min-w-0 flex-1 text-[15px]">
        <b className="font-bold">{props.space.name}</b>에 넣을 앱을 골라요
      </span>
    </div>
  );
}

function CategoryChips(props: {
  current: TemplateCategory | null;
  onPick: (c: TemplateCategory | null) => void;
}) {
  const chips: { id: TemplateCategory | null; label: string }[] = [
    { id: null, label: "전체" },
    ...STORE_CATEGORIES.map((c) => ({ id: c, label: TEMPLATE_CATEGORY_LABEL[c] })),
  ];
  return (
    <div className="sticky top-0 z-10 -mx-4 mt-4 bg-bg/95 px-4 py-2 backdrop-blur">
      <ul
        aria-label="분류"
        className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {chips.map((c) => {
          const on = c.id === props.current;
          const I = c.id ? CATEGORY_ICON[c.id] : null;
          const tint = c.id ? CATEGORY_TINT[c.id] : null;
          return (
            <li key={c.label} className="shrink-0">
              <button
                type="button"
                aria-pressed={on}
                onClick={() => props.onPick(c.id)}
                className={cn(
                  "inline-flex h-10 items-center gap-1.5 rounded-full border px-4 text-[15px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  on
                    ? "border-ink bg-ink text-surface"
                    : "border-line bg-surface text-ink hover:bg-bg",
                )}
              >
                {I && (
                  <I size={16} weight="fill" aria-hidden className={on ? undefined : tint?.fg} />
                )}
                {c.label}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
