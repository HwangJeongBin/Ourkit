import {
  type Me,
  STORE_CATEGORIES,
  type Space,
  TEMPLATE_CATEGORY_LABEL,
  type TemplateCategory,
  type TemplateSummary,
  byUses,
  templateFitsSpace,
} from "@ourkit/schema";
import { CaretRight } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Card } from "../ui/card";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { TabBar } from "../ui/tab-bar";
import {
  CATEGORY_ABOUT,
  CATEGORY_ICON,
  CATEGORY_TINT,
  CardGrid,
  FeatureCard,
  StoreCard,
} from "./store-parts";

/** '전체'에서 분류마다 먼저 보여 줄 수 */
const PER_SECTION = 4;
/** 맨 위 가로로 넘기는 추천 수 */
const FEATURED = 5;

/** 스토어 주소. space 가 있으면 그 공간에 넣을 앱을 고르는 중이라 계속 이어 붙입니다. */
export function storeUrl(opts: { category?: TemplateCategory | null; spaceId?: string | null }) {
  const q = new URLSearchParams();
  if (opts.category) q.set("cat", opts.category);
  if (opts.spaceId) q.set("space", opts.spaceId);
  const s = q.toString();
  return s ? `/store?${s}` : "/store";
}

export function storeItemUrl(id: string, spaceId: string | null) {
  return spaceId ? `/store/${id}?space=${encodeURIComponent(spaceId)}` : `/store/${id}`;
}

/**
 * 스토어(결정 2026-12-14): 로그인 없이 둘러보고, 가져오기만 로그인.
 * 분류 칩(전체·커플·친구·모임·가족·기타) → 추천 줄 + 분류별 2칸 격자.
 * 공간에서 '스토어에서 더 보기'로 오면 그 공간 이름을 위에 띄우고, 공개 공간이면 넣을 수 있는 앱만 보여 줍니다.
 */
export function StoreScreen(props: {
  category: TemplateCategory | null;
  spaceId: string | null;
  me: Me | null;
}) {
  const [list, setList] = useState<TemplateSummary[] | null>(null);
  const [space, setSpace] = useState<Space | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { category, spaceId } = props;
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

  const pick = (c: TemplateCategory | null) =>
    navigate(storeUrl({ category: c, spaceId }), { replace: true });

  const visible = list
    ? byUses(list.filter((t) => !space || templateFitsSpace(t, space.kind)))
    : [];
  const inCategory = (c: TemplateCategory) => visible.filter((t) => t.category === c);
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
          <p className="mt-3 text-[15px] text-muted">마음에 드는 앱을 골라 우리 공간에 가져가요</p>
          <h1 className="mt-0.5 text-[32px] leading-tight">스토어</h1>
        </>
      )}

      <CategoryChips current={category} onPick={pick} />
      <p className="mt-1 text-[13px] text-muted">
        {category ? CATEGORY_ABOUT[category] : "가져온 앱은 이름과 문구를 우리에게 맞게 바꿔 써요."}
      </p>

      {err && (
        <div className="mt-4">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      {list === null && !err && <Loading />}

      {list !== null &&
        (category ? (
          <section aria-label={`${TEMPLATE_CATEGORY_LABEL[category]} 앱`} className="mt-5">
            <p className="mb-3 text-sm font-semibold text-muted">
              앱 {inCategory(category).length}개
            </p>
            <CardGrid>
              {inCategory(category).map((t) => (
                <li key={t.id}>
                  <StoreCard template={t} to={itemUrl(t)} hideCategory />
                </li>
              ))}
            </CardGrid>
          </section>
        ) : (
          <>
            <Section
              id="store-featured"
              title={visible.some((t) => t.uses) ? "많이 쓰는 앱" : "추천 앱"}
            >
              <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {visible.slice(0, FEATURED).map((t) => (
                  <li key={t.id} className="snap-start">
                    <FeatureCard template={t} to={itemUrl(t)} />
                  </li>
                ))}
              </ul>
            </Section>
            {STORE_CATEGORIES.map((c) => {
              const xs = inCategory(c);
              if (xs.length === 0) return null;
              return (
                <Section
                  key={c}
                  id={`store-${c}`}
                  title={TEMPLATE_CATEGORY_LABEL[c]}
                  icon={c}
                  more={
                    xs.length > PER_SECTION ? (
                      <button
                        type="button"
                        onClick={() => pick(c)}
                        className="inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[13px] font-semibold text-muted hover:bg-ink/5 hover:text-ink"
                      >
                        {xs.length}개 모두 보기 <CaretRight size={13} weight="bold" />
                      </button>
                    ) : null
                  }
                >
                  <CardGrid>
                    {xs.slice(0, PER_SECTION).map((t) => (
                      <li key={t.id}>
                        <StoreCard template={t} to={itemUrl(t)} hideCategory />
                      </li>
                    ))}
                  </CardGrid>
                </Section>
              );
            })}
          </>
        ))}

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

function Section(props: {
  id: string;
  title: string;
  icon?: TemplateCategory;
  more?: ReactNode;
  children: ReactNode;
}) {
  const I = props.icon ? CATEGORY_ICON[props.icon] : null;
  return (
    <section aria-labelledby={props.id} className="mt-7">
      <div className="mb-3 flex items-center gap-2">
        {I && props.icon && (
          <span
            aria-hidden
            className={cn(
              "flex size-7 items-center justify-center rounded-full",
              CATEGORY_TINT[props.icon].bg,
              CATEGORY_TINT[props.icon].fg,
            )}
          >
            <I size={15} weight="fill" />
          </span>
        )}
        <h2 id={props.id} className="flex-1 text-[19px]">
          {props.title}
        </h2>
        {props.more}
      </div>
      {props.children}
    </section>
  );
}
