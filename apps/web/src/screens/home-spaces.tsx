import {
  SPACE_KIND_LABEL,
  type Space,
  type SpaceKind,
  findTemplate,
  isGroupSpace,
} from "@ourkit/schema";
import {
  CaretRight,
  type Icon,
  Plus,
  SquaresFour,
  Storefront,
  UsersThree,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { cn } from "../lib/cn";
import { SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { track } from "../lib/track";
import { Link } from "../router";
import { ErrorNote, Loading } from "../ui/page";
import { NewSpaceSheet } from "./new-space-sheet";
import { StoreCard } from "./store-parts";

/** 홈 '이런 앱도 만들 수 있어요'에 보이는 템플릿(종류마다 하나, 공통 하나). */
const SUGGESTED_TEMPLATES = ["bucket-list", "surprise-rolling", "chore-chart", "dinner-menu"];

/**
 * 공간이 하나라도 있는 사람(또는 불러오는 중)의 홈: 인사, 함께 쓰는 공간 타일(2칸),
 * 공개 공간, 추천 앱, 새 공간 만들기 창. 설계 시안: 홈 다시 그리기(2026-12-13).
 */
export function HomeSpaces(props: {
  displayName: string;
  spaces: Space[] | null;
  error: string | null;
}) {
  const { spaces } = props;
  const groups = spaces?.filter((s) => isGroupSpace(s.kind)) ?? [];
  const publics = spaces?.filter((s) => !isGroupSpace(s.kind)) ?? [];
  const [sheet, setSheet] = useState<{
    kind: SpaceKind | null;
    next?: (s: Space) => string;
  } | null>(null);

  const openSheet = (kind: SpaceKind | null, next?: (s: Space) => string) => {
    track({ name: "space_create_start", props: {} });
    setSheet({ kind, next });
  };

  const name = props.displayName.trim();
  const appCount = spaces?.reduce((n, s) => n + s.appCount, 0) ?? 0;
  return (
    <>
      <HomeHero
        greeting={`${name ? `${name}님, ` : ""}오늘은 뭘 같이 해 볼까요?`}
        stats={spaces ? { spaces: spaces.length, apps: appCount } : null}
      />
      {props.error && (
        <div className="mt-3">
          <ErrorNote>{props.error}</ErrorNote>
        </div>
      )}
      {spaces === null ? (
        !props.error && <Loading />
      ) : (
        <>
          <Section id="group-spaces" title="함께 쓰는 공간" count={groups.length}>
            <ul className="grid grid-cols-2 gap-3">
              {groups.map((s) => (
                <li key={s.id}>
                  <GroupTile space={s} />
                </li>
              ))}
              <li>
                <button
                  type="button"
                  aria-label="새 공간 만들기"
                  onClick={() => openSheet(null)}
                  className="group flex h-full min-h-[160px] w-full flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-dashed border-[#E2D5C5] bg-white/50 px-3 text-center transition hover:border-accent/40 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="flex size-12 items-center justify-center rounded-[16px] bg-accent text-white shadow-[0_6px_14px_rgb(232_76_76/0.28)] transition-transform duration-300 group-hover:rotate-90 motion-reduce:transition-none">
                    <Plus size={22} weight="bold" />
                  </span>
                  <span className="text-[15px] font-bold">새 공간</span>
                  <span className="-mt-1.5 text-[12px] leading-snug text-muted">
                    초대해서 함께 써요
                  </span>
                </button>
              </li>
            </ul>
          </Section>

          <Section id="public-spaces" title="공개 공간" count={publics.length}>
            {publics.length === 0 ? (
              <button
                type="button"
                onClick={() => openSheet("public")}
                className="flex w-full items-center gap-3 rounded-[22px] border-2 border-dashed border-[#C9DAF5] bg-white/50 p-4 text-left transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <KindBadge kind="public" className={SPACE_KIND_TINT.public.bg} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">공개 공간 만들기</span>
                  <span className="block text-[13px] leading-snug text-muted">
                    링크 하나로 누구나 참여하는 앱을 모아 두는 곳이에요.
                  </span>
                </span>
                <CaretRight size={18} className="text-muted" />
              </button>
            ) : (
              <ul className="space-y-2.5">
                {publics.map((s) => (
                  <li key={s.id}>
                    <PublicRow space={s} />
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            id="suggested-apps"
            title="이런 앱도 만들 수 있어요"
            more={
              <Link
                to="/store"
                className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[13px] font-semibold text-muted hover:bg-ink/5 hover:text-ink"
              >
                스토어 <CaretRight size={13} weight="bold" />
              </Link>
            }
          >
            <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {SUGGESTED_TEMPLATES.map((id) => {
                const t = findTemplate(id);
                if (!t) return null;
                return (
                  <li key={id} className="flex w-[164px] shrink-0 snap-start">
                    <StoreCard template={t} to={`/store/${t.id}`} />
                  </li>
                );
              })}
              <li className="flex w-[124px] shrink-0 snap-start">
                <Link
                  to="/store"
                  className="flex w-full flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed border-line bg-white/50 p-3 text-center transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="flex size-11 items-center justify-center rounded-[14px] bg-[#FDE8EE] text-accent">
                    <Storefront size={22} weight="fill" aria-hidden />
                  </span>
                  <span className="text-[14px] font-bold leading-snug">
                    스토어에서
                    <br />더 보기
                  </span>
                </Link>
              </li>
            </ul>
          </Section>
        </>
      )}
      <NewSpaceSheet
        open={sheet !== null}
        onOpenChange={(o) => {
          if (!o) setSheet(null);
        }}
        kind={sheet?.kind}
        next={sheet?.next}
      />
    </>
  );
}

function Section(props: {
  id: string;
  title: string;
  count?: number;
  more?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={props.id} className="mt-7">
      <div className="mb-3 flex items-center gap-2">
        <h2 id={props.id} className="text-[19px]">
          {props.title}
        </h2>
        {props.count !== undefined && (
          <span
            aria-hidden
            className="rounded-full bg-[#F3EBE1] px-2 py-0.5 text-xs font-bold text-muted"
          >
            {props.count}
          </span>
        )}
        {props.more && <span className="ml-auto">{props.more}</span>}
      </div>
      {props.children}
    </section>
  );
}

/** 머리 콜라주 자리: 오른쪽 위에 기울여 흩어 놓은 공간 종류 아이콘 네 개(스토어 머리와 같은 결) */
const COLLAGE: readonly {
  kind: SpaceKind;
  top: number;
  right: number;
  size: number;
  rotate: number;
  delay: string;
}[] = [
  { kind: "couple", top: 18, right: 18, size: 60, rotate: 8, delay: "0s" },
  { kind: "friends", top: 14, right: 94, size: 42, rotate: -12, delay: "1.2s" },
  { kind: "family", top: 70, right: 86, size: 46, rotate: -8, delay: "0.6s" },
  { kind: "public", top: 90, right: 14, size: 50, rotate: -4, delay: "1.8s" },
];

/** 홈 머리: 따뜻한 그라데이션 위에 인사·제목·요약, 오른쪽에 공간 종류 콜라주(스토어 머리를 참고, 2026-12-14) */
function HomeHero(props: { greeting: string; stats: { spaces: number; apps: number } | null }) {
  return (
    <section
      aria-labelledby="home-title"
      className="relative mt-2 overflow-hidden rounded-[28px] px-5 pb-5 pt-6"
      style={{ background: "linear-gradient(140deg, #FFF0D6 0%, #FFE4DE 50%, #E2F2E8 100%)" }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute -left-10 -top-12 size-40 rounded-full bg-white/40 blur-2xl"
      />
      <p className="relative text-[13px] font-semibold text-accent">우리끼리 쓰는 공간</p>
      <h1 id="home-title" className="relative mt-1 text-[34px] leading-none">
        내 공간
      </h1>
      <p className="relative mt-3 max-w-[11.5rem] text-[14px] leading-snug text-[#5F5752]">
        {props.greeting}
      </p>
      {props.stats && (
        <ul className="relative mt-4 flex gap-1.5" aria-label="내 공간 요약">
          <HeroPill icon={UsersThree}>공간 {props.stats.spaces}개</HeroPill>
          <HeroPill icon={SquaresFour}>앱 {props.stats.apps}개</HeroPill>
        </ul>
      )}
      {COLLAGE.map((c) => {
        const I = SPACE_KIND_ICON[c.kind];
        return (
          <span
            key={c.kind}
            aria-hidden
            className="absolute"
            style={{ top: c.top, right: c.right, transform: `rotate(${c.rotate}deg)` }}
          >
            <span
              className={cn(
                "flex items-center justify-center rounded-[30%] border-[3px] border-white shadow-[0_6px_16px_rgba(70,40,30,0.12)] motion-safe:animate-[ok-float_3.6s_ease-in-out_infinite_alternate]",
                SPACE_KIND_TINT[c.kind].bg,
                SPACE_KIND_TINT[c.kind].fg,
              )}
              style={{ width: c.size, height: c.size, animationDelay: c.delay }}
            >
              <I size={Math.round(c.size * 0.46)} weight="fill" />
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

function KindBadge(props: { kind: SpaceKind; className?: string }) {
  const I = SPACE_KIND_ICON[props.kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-[16px] shadow-sm",
        SPACE_KIND_TINT[props.kind].fg,
        props.className,
      )}
    >
      <I size={24} weight="fill" />
    </span>
  );
}

/** 타일 오른쪽 아래에 크게 흐리게 깔리는 종류 아이콘(꾸밈) */
function KindWatermark(props: { kind: SpaceKind }) {
  const I = SPACE_KIND_ICON[props.kind];
  return (
    <I
      aria-hidden
      size={92}
      weight="fill"
      className={cn(
        "pointer-events-none absolute -bottom-5 -right-4 rotate-[-12deg] opacity-[0.1] transition-transform duration-300 group-hover:rotate-[-4deg] motion-reduce:transition-none",
        SPACE_KIND_TINT[props.kind].fg,
      )}
    />
  );
}

const TILE =
  "group relative overflow-hidden shadow-[0_1px_3px_rgb(41_37_36/0.06)] transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 motion-reduce:hover:translate-y-0";

function GroupTile(props: { space: Space }) {
  const s = props.space;
  return (
    <Link
      to={`/s/${s.id}`}
      className={cn(
        TILE,
        "flex h-full min-h-[160px] flex-col rounded-[24px] p-4",
        SPACE_KIND_TINT[s.kind].bg,
      )}
    >
      <KindWatermark kind={s.kind} />
      <KindBadge kind={s.kind} className="relative bg-white" />
      <span className="relative mt-auto block pt-4">
        <span className="line-clamp-2 block text-[17px] font-bold leading-snug">{s.name}</span>
        <span className="mt-0.5 block text-[13px] text-[#5F5752]">
          {SPACE_KIND_LABEL[s.kind]} · {s.memberCount}명 · 앱 {s.appCount}개
        </span>
      </span>
    </Link>
  );
}

function PublicRow(props: { space: Space }) {
  const s = props.space;
  return (
    <Link
      to={`/s/${s.id}`}
      className={cn(TILE, "flex items-center gap-3 rounded-[22px] p-4", SPACE_KIND_TINT.public.bg)}
    >
      <KindWatermark kind="public" />
      <KindBadge kind="public" className="relative bg-white" />
      <span className="relative min-w-0 flex-1">
        <span className="block truncate text-[17px] font-bold">{s.name}</span>
        <span className="block text-[13px] text-[#5F5752]">
          링크로 누구나 참여 · 앱 {s.appCount}개
        </span>
      </span>
      <CaretRight size={18} className="relative text-[#5F5752]" />
    </Link>
  );
}
