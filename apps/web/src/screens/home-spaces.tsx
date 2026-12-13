import {
  SPACE_KIND_LABEL,
  type Space,
  type SpaceKind,
  type TemplateCategory,
  findTemplate,
  isGroupSpace,
} from "@ourkit/schema";
import { CaretRight, Plus } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { cn } from "../lib/cn";
import { SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { ErrorNote, Loading } from "../ui/page";
import { NewSpaceSheet } from "./new-space-sheet";

/** 홈 '이런 앱도 만들 수 있어요'에 보이는 템플릿(종류마다 하나, 공통 하나). */
const SUGGESTED_TEMPLATES = ["bucket-list", "surprise-rolling", "chore-chart", "dinner-menu"];

const CATEGORY_TAG: Record<TemplateCategory, string> = {
  couple: "커플 공간",
  friends: "친구·모임 공간",
  family: "가족 공간",
  all: "어느 공간이든",
};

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

  /** 추천 앱: 맞는 종류의 공간이 있으면 그 공간에서 바로 만들고, 없으면 그 종류로 새 공간부터. */
  const startTemplate = (id: string, category: TemplateCategory) => {
    const target =
      category === "all" ? (groups[0] ?? publics[0]) : groups.find((s) => s.kind === category);
    if (target) navigate(`/s/${target.id}/new/${id}`);
    else openSheet(category === "all" ? null : category, (s) => `/s/${s.id}/new/${id}`);
  };

  const name = props.displayName.trim();
  return (
    <>
      <p className="mt-3 text-[15px] text-muted">
        {name ? `${name}님, ` : ""}오늘은 뭘 같이 해 볼까요?
      </p>
      <h1 className="mt-0.5 text-[32px] leading-tight">내 공간</h1>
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
                  className="flex min-h-[148px] w-full flex-col items-center justify-center gap-2 rounded-[22px] border-2 border-dashed border-[#E2D5C5] text-muted transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="flex size-11 items-center justify-center rounded-full bg-accent text-white">
                    <Plus size={22} weight="bold" />
                  </span>
                  <span className="text-[15px] font-semibold">새 공간</span>
                </button>
              </li>
            </ul>
          </Section>

          <Section id="public-spaces" title="공개 공간" count={publics.length}>
            {publics.length === 0 ? (
              <button
                type="button"
                onClick={() => openSheet("public")}
                className="flex w-full items-center gap-3 rounded-[20px] border-2 border-dashed border-[#C9DAF5] p-4 text-left transition hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <KindBadge kind="public" className={SPACE_KIND_TINT.public.bg} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold">공개 공간 만들기</span>
                  <span className="block text-[13px] text-muted">
                    링크 하나로 누구나 참여하는 앱을 모아 두는 곳이에요.
                  </span>
                </span>
                <CaretRight size={18} className="text-muted" />
              </button>
            ) : (
              <ul className="space-y-2.5">
                {publics.map((s) => (
                  <li key={s.id}>
                    <Link
                      to={`/s/${s.id}`}
                      className={cn(
                        "flex items-center gap-3 rounded-[20px] p-4 transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                        SPACE_KIND_TINT.public.bg,
                      )}
                    >
                      <KindBadge kind="public" className="bg-white" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[17px] font-bold">{s.name}</span>
                        <span className="block text-[13px] text-[#5F5752]">
                          링크로 누구나 참여 · 앱 {s.appCount}개
                        </span>
                      </span>
                      <CaretRight size={18} className="text-[#5F5752]" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section id="suggested-apps" title="이런 앱도 만들 수 있어요">
            <ul className="-mx-4 flex snap-x gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {SUGGESTED_TEMPLATES.map((id) => {
                const t = findTemplate(id);
                if (!t) return null;
                const tint = t.category === "all" ? null : SPACE_KIND_TINT[t.category];
                return (
                  <li key={id} className="snap-start">
                    <button
                      type="button"
                      onClick={() => startTemplate(t.id, t.category)}
                      className="flex h-full w-[136px] shrink-0 flex-col rounded-[18px] border border-line bg-surface p-3.5 text-left transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "flex size-11 items-center justify-center rounded-full text-[22px]",
                          tint ? tint.bg : "bg-[#F3EBE1]",
                        )}
                      >
                        {t.emoji}
                      </span>
                      <span className="mt-2.5 block text-[15px] font-bold leading-snug">
                        {t.name}
                      </span>
                      <span className="mt-1 block text-xs text-muted">
                        {CATEGORY_TAG[t.category]}
                      </span>
                    </button>
                  </li>
                );
              })}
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

function Section(props: { id: string; title: string; count?: number; children: ReactNode }) {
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
      </div>
      {props.children}
    </section>
  );
}

function KindBadge(props: { kind: SpaceKind; className?: string }) {
  const I = SPACE_KIND_ICON[props.kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-full",
        SPACE_KIND_TINT[props.kind].fg,
        props.className,
      )}
    >
      <I size={22} weight="fill" />
    </span>
  );
}

function GroupTile(props: { space: Space }) {
  const s = props.space;
  const tint = SPACE_KIND_TINT[s.kind];
  return (
    <Link
      to={`/s/${s.id}`}
      className={cn(
        "flex min-h-[148px] flex-col justify-between rounded-[22px] p-4 transition hover:brightness-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        tint.bg,
      )}
    >
      <KindBadge kind={s.kind} className="bg-white" />
      <span className="mt-3 block">
        <span className="line-clamp-2 block text-[17px] font-bold leading-snug">{s.name}</span>
        <span className="mt-0.5 block text-[13px] text-[#5F5752]">
          {SPACE_KIND_LABEL[s.kind]} · {s.memberCount}명 · 앱 {s.appCount}개
        </span>
      </span>
    </Link>
  );
}
