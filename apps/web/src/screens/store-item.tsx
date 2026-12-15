import {
  type Me,
  type QuizConfig,
  SPACE_KIND_LABEL,
  type Space,
  type SpaceKind,
  TEMPLATE_CATEGORY_LABEL,
  type Template,
  type TemplateSummary,
  similarTemplates,
  storeItemIdOf,
  templateFitsSpace,
  templateFixable,
  templateLinkShareable,
} from "@ourkit/schema";
import {
  CaretRight,
  ChatCircleDots,
  Copy,
  Eye,
  type Icon,
  LinkSimple,
  LockSimple,
  PencilSimple,
  Plus,
  X,
} from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type ReactNode, useCallback, useEffect, useId, useState } from "react";
import { api } from "../api";
import { PreviewSheet } from "../engines/html/preview";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { track } from "../lib/track";
import { Link, fixFeedbackUrl, navigate } from "../router";
import { Button } from "../ui/button";
import { BottomBar, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { NewSpaceSheet } from "./new-space-sheet";
import { ReportButton } from "./report";
import { storeItemUrl, storeUrl } from "./store";
import {
  AppThumb,
  CATEGORY_ICON,
  CATEGORY_TINT,
  CardGrid,
  CardSkeleton,
  StoreCard,
  creatorText,
  templateTint,
} from "./store-parts";

/**
 * 스토어의 앱 하나(결정 2026-12-14): 큰 소개 → 이런 앱이에요(예시·미리 써 보기) → 가져오면 → 공간에 가져오기.
 * 가져오기는 그 공간에 새 앱을 만드는 기존 흐름(/s/:id/new/:tpl)으로 보냅니다. 기록은 따라가지 않아요.
 */
export function StoreItemScreen(props: {
  templateId: string;
  spaceId: string | null;
  me: Me | null;
}) {
  const [tpl, setTpl] = useState<Template | null>(null);
  const [space, setSpace] = useState<Space | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const [picking, setPicking] = useState(false);
  const [newSpace, setNewSpace] = useState(false);
  const [all, setAll] = useState<TemplateSummary[] | null>(null);
  const { spaceId, me } = props;

  useEffect(() => {
    // 비슷한 앱을 눌러 옮겨 오면 앞 앱을 잠깐이라도 보여 주지 않게
    setTpl(null);
    setPreview(false);
    api.templates
      .get(props.templateId)
      .then((t) => {
        setTpl(t);
        track({ name: "tpl_open", props: {} }, { template: t.id });
      })
      .catch((e) => setErr(errorText(e)));
  }, [props.templateId]);
  useEffect(() => {
    api.templates
      .list()
      .then((r) => setAll(r.templates))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!spaceId || !me) return;
    api.spaces
      .get(spaceId)
      .then(setSpace)
      .catch(() => {});
  }, [spaceId, me]);

  const back = storeUrl({ spaceId });
  if (err) {
    return (
      <Page nav>
        <TopBar back={back} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!tpl) {
    return (
      <Page nav>
        <TopBar back={back} />
        <ItemSkeleton />
      </Page>
    );
  }

  const shareable = templateLinkShareable(tpl);
  const storeId = storeItemIdOf(tpl.id);
  const blocked = space !== null && !templateFitsSpace(tpl, space.kind);
  const target = (id: string) => `/s/${id}/new/${tpl.id}`;
  const similar = all
    ? similarTemplates(
        all.filter((t) => !space || templateFitsSpace(t, space.kind)),
        tpl,
      )
    : [];

  const importIt = () => {
    if (!me) {
      track({ name: "store_import", props: { to: "login" } }, { template: tpl.id });
      navigate(
        `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`,
      );
      return;
    }
    if (spaceId) {
      track({ name: "store_import", props: { to: "space" } }, { template: tpl.id });
      navigate(target(spaceId));
      return;
    }
    setPicking(true);
  };

  return (
    // 휴대폰·패드: 가져오기 버튼이 하단 탭 위에 얹혀 아래 여백을 더 둠
    <Page wide nav className="pb-44">
      <TopBar back={back} />
      {/* 노트북: 왼쪽에 첫 화면(따라 내려옴), 오른쪽에 소개. 휴대폰·패드는 위에서 아래로 */}
      <div className="lg:grid lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-x-10">
        <div className="lg:col-start-2 lg:row-start-1">
          <Hero template={tpl} />
        </div>

        <Section
          title="이런 앱이에요"
          className="lg:sticky lg:top-16 lg:col-start-1 lg:row-span-3 lg:row-start-1 lg:mt-0"
        >
          <Screen template={tpl} />
          {tpl.html && (
            <Button variant="secondary" className="mt-3 w-full" onClick={() => setPreview(true)}>
              <Eye size={18} /> 미리 써 보기
            </Button>
          )}
        </Section>

        <Section title="가져오면" className="lg:col-start-2">
          <ul className="space-y-3 rounded-[20px] border border-line bg-surface p-4">
            <Point icon={Copy}>
              우리 공간에 새로 하나 생겨요. 다른 사람이 남긴 기록은 따라오지 않아요.
            </Point>
            <Point icon={PencilSimple}>
              {tpl.engine === "html"
                ? "날짜·주인공 같은 설정은 가져온 뒤 앱 오른쪽 위 ⚙️에서 정해요."
                : "이름과 문구는 가져오면서 우리에게 맞게 바꿔요."}
            </Point>
            <Point icon={shareable ? LinkSimple : LockSimple}>
              {shareable
                ? "링크로 가입하지 않은 사람도 부를 수 있어요."
                : "기록은 공간 멤버끼리만 봐요. 링크로 공유하거나 공개 공간에 넣을 수 없어요."}
            </Point>
          </ul>
        </Section>

        <div className="lg:col-start-2">
          {!preview && (
            <Button
              size="lg"
              className="mt-5 hidden w-full lg:flex"
              onClick={importIt}
              disabled={blocked}
            >
              {space ? `‘${space.name}’에 가져오기` : "공간에 가져오기"}
            </Button>
          )}
          {storeId ? (
            <div className="mt-6 text-center">
              <ReportButton
                about="사용자가 만들어 올린 앱이에요. Ourkit 운영자가 확인하고, 여러 사람이 신고하면 확인할 때까지 스토어에서 잠시 내려요."
                onReport={(input) => api.store.report(storeId, input)}
              />
            </div>
          ) : (
            me &&
            templateFixable(tpl.id) && (
              <div className="mt-6 text-center">
                <Link
                  to={fixFeedbackUrl(tpl.id, "store", spaceId)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-3 text-sm text-muted hover:bg-ink/5"
                >
                  <ChatCircleDots size={18} /> 이 템플릿, 이렇게 고쳐 주세요
                </Link>
              </div>
            )
          )}

          {blocked && (
            <p className="mt-4 rounded-md bg-[#FFF3C4] px-3 py-2 text-sm">
              ‘{space?.name}’은 공개 공간이라 이 앱을 넣을 수 없어요.
            </p>
          )}
        </div>
      </div>

      {similar.length > 0 && (
        <Section title="비슷한 앱">
          <CardGrid>
            {similar.map((t) => (
              <li key={t.id}>
                <StoreCard template={t} to={storeItemUrl(t.id, spaceId)} />
              </li>
            ))}
          </CardGrid>
        </Section>
      )}

      {/* 노트북에서는 아래에 떠 있지 않고 오른쪽 설명 칸 안(가져오면 아래)에 둠 */}
      {!preview && (
        <BottomBar nav className="lg:hidden">
          <Button size="lg" onClick={importIt} disabled={blocked}>
            {space ? `‘${space.name}’에 가져오기` : "공간에 가져오기"}
          </Button>
        </BottomBar>
      )}

      {preview && tpl.html && (
        <PreviewSheet
          html={tpl.html}
          secrets={null}
          title={tpl.title}
          me={me?.displayName || "나"}
          onClose={() => setPreview(false)}
        >
          <Button
            size="lg"
            disabled={blocked}
            onClick={() => {
              setPreview(false);
              importIt();
            }}
          >
            공간에 가져오기
          </Button>
        </PreviewSheet>
      )}

      {me && (
        <PickSpaceSheet
          open={picking}
          onOpenChange={setPicking}
          template={tpl}
          onPick={(s) => {
            track({ name: "store_import", props: { to: "space" } }, { template: tpl.id });
            navigate(target(s.id));
          }}
          onNew={() => {
            setPicking(false);
            setNewSpace(true);
          }}
        />
      )}
      <NewSpaceSheet
        open={newSpace}
        onOpenChange={setNewSpace}
        kind={tpl.category === "all" ? null : tpl.category}
        next={(s) => {
          track({ name: "store_import", props: { to: "new_space" } }, { template: tpl.id });
          return target(s.id);
        }}
      />
    </Page>
  );
}

function Hero(props: { template: Template }) {
  const t = props.template;
  const I = CATEGORY_ICON[t.category];
  const by = creatorText(t);
  return (
    <header
      className="rounded-[28px] px-5 pb-6 pt-7 text-center"
      style={{ background: templateTint(t) }}
    >
      <span
        aria-hidden
        className="mx-auto flex size-24 items-center justify-center rounded-[30px] bg-white/85 text-[56px] shadow-sm"
      >
        {t.emoji}
      </span>
      <h1 className="mt-4 text-[26px] leading-tight">{t.name}</h1>
      <p className="mx-auto mt-2 max-w-[30ch] text-[15px] text-[#5F5752]">{t.description}</p>
      {by && <p className="mt-1.5 text-[13px] font-semibold text-[#6B5E54]">{by}</p>}
      <div className="mt-4 flex flex-wrap justify-center gap-1.5">
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full bg-white/85 px-3 py-1 text-[13px] font-semibold",
            CATEGORY_TINT[t.category].fg,
          )}
        >
          <I size={14} weight="fill" aria-hidden />
          {TEMPLATE_CATEGORY_LABEL[t.category]}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/85 px-3 py-1 text-[13px] font-semibold text-[#5F5752]">
          {templateLinkShareable(t) ? (
            <>
              <LinkSimple size={14} weight="bold" aria-hidden /> 링크로 함께
            </>
          ) : (
            <>
              <LockSimple size={14} weight="bold" aria-hidden /> 멤버끼리
            </>
          )}
        </span>
      </div>
    </header>
  );
}

/** 불러오는 동안: 머리와 첫 칸 모양만 */
function ItemSkeleton() {
  return (
    <output aria-label="앱을 불러오는 중" className="block">
      <div aria-hidden>
        <div className="flex flex-col items-center rounded-[28px] bg-[#F1EAE2] px-5 pb-6 pt-7 motion-safe:animate-pulse">
          <span className="size-24 rounded-[30px] bg-white/70" />
          <span className="mt-4 h-7 w-40 rounded-full bg-white/70" />
          <span className="mt-3 h-4 w-56 rounded-full bg-white/60" />
          <span className="mt-4 h-6 w-36 rounded-full bg-white/60" />
        </div>
        <span className="mt-7 block h-6 w-28 rounded-full bg-[#F1EAE2] motion-safe:animate-pulse" />
        <div className="mt-3 grid grid-cols-2 gap-3">
          <CardSkeleton />
          <CardSkeleton />
        </div>
      </div>
    </output>
  );
}

/**
 * 앱 첫 화면(썸네일)을 휴대폰 틀에 담아 보여 줍니다. 썸네일이 없으면 엔진별 예시(Sample).
 * HTML 앱은 아래 '미리 써 보기'로 직접 눌러 봐요.
 */
function Screen(props: { template: Template }) {
  const t = props.template;
  return (
    <AppThumbFrame template={t} fallback={<Sample template={t} />}>
      {t.engine === "html"
        ? "앱을 열면 처음 보이는 화면이에요. 아래에서 직접 눌러 볼 수 있어요."
        : "공간에 막 가져왔을 때 화면이에요. 내용은 가져오면서 바꿀 수 있어요."}
    </AppThumbFrame>
  );
}

function AppThumbFrame(props: { template: Template; fallback: ReactNode; children: ReactNode }) {
  const t = props.template;
  const [ok, setOk] = useState(true);
  const fail = useCallback(() => setOk(false), []);
  if (!ok) return <>{props.fallback}</>;
  return (
    <figure
      className="overflow-hidden rounded-[24px] px-5 pt-5"
      style={{ background: templateTint(t) }}
    >
      <div className="mx-auto w-[220px] overflow-hidden rounded-t-[26px] border-x-[6px] border-t-[6px] border-[#2B2522] bg-white shadow-[0_10px_30px_rgb(41_37_36/0.18)]">
        <div aria-hidden className="flex h-5 items-center justify-center bg-[#2B2522]">
          <span className="h-1.5 w-12 rounded-full bg-white/25" />
        </div>
        <AppThumb template={t} className="block h-auto w-full" onFail={fail} />
      </div>
      <figcaption className="-mx-5 bg-white/70 px-5 py-2.5 text-center text-[13px] text-[#5F5752]">
        {props.children}
      </figcaption>
    </figure>
  );
}

function Section(props: { title: string; className?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("mt-7", props.className)}>
      <h2 id={id} className="mb-3 text-[19px]">
        {props.title}
      </h2>
      {props.children}
    </section>
  );
}

function Point(props: { icon: Icon; children: React.ReactNode }) {
  const I = props.icon;
  return (
    <li className="flex gap-3 text-[15px]">
      <span
        aria-hidden
        className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#F3EBE1] text-[#6B5E54]"
      >
        <I size={17} weight="bold" />
      </span>
      <span className="pt-1">{props.children}</span>
    </li>
  );
}

/** 엔진마다 실제 내용 일부를 보여 줍니다. HTML 앱은 '미리 써 보기'로 직접 눌러 봐요. */
function Sample(props: { template: Template }) {
  const t = props.template;
  const cfg = t.config as Record<string, unknown>;
  const intro = typeof cfg.intro === "string" ? cfg.intro : null;
  const box = "rounded-[20px] border border-line bg-surface p-4";

  if (t.engine === "qna") {
    const qs = (cfg.questions as { text: string }[] | undefined) ?? [];
    return (
      <div className={box}>
        {intro && <p className="text-[15px] text-muted">{intro}</p>}
        <ol className="mt-3 space-y-2">
          {qs.slice(0, 4).map((q, i) => (
            <li key={q.text} className="flex gap-2.5 rounded-[14px] bg-bg px-3 py-2.5 text-[15px]">
              <span className="font-bold text-accent">Q{i + 1}</span>
              {q.text}
            </li>
          ))}
        </ol>
        {qs.length > 4 && <p className="mt-2 text-[13px] text-muted">외 {qs.length - 4}개 질문</p>}
      </div>
    );
  }
  if (t.engine === "quiz") {
    const qs = (cfg as QuizConfig).questions ?? [];
    const q = qs[0];
    return (
      <div className={box}>
        {intro && <p className="text-[15px] text-muted">{intro}</p>}
        {q && (
          <div className="mt-3 rounded-[14px] bg-bg p-3">
            <p className="text-[15px] font-semibold">Q1. {q.text}</p>
            <ul className="mt-2 grid grid-cols-2 gap-1.5">
              {q.choices.map((c) => (
                <li
                  key={c}
                  className="rounded-[10px] border border-line bg-surface px-2.5 py-1.5 text-sm"
                >
                  {c}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mt-2 text-[13px] text-muted">문제 {qs.length}개 · 다 풀면 점수와 순위</p>
      </div>
    );
  }
  if (t.engine === "checklist") {
    const items = (t.seed?.items as { text: string }[] | undefined) ?? [];
    return (
      <div className={box}>
        {intro && <p className="text-[15px] text-muted">{intro}</p>}
        <ul className="mt-3 space-y-1.5">
          {items.slice(0, 4).map((x, i) => (
            <li key={x.text} className="flex items-center gap-2.5 text-[15px]">
              <span
                aria-hidden
                className={cn(
                  "flex size-5 items-center justify-center rounded-full border-2",
                  i === 0 ? "border-accent bg-accent text-[11px] text-white" : "border-line",
                )}
              >
                {i === 0 ? "✓" : ""}
              </span>
              <span className={i === 0 ? "text-muted line-through" : undefined}>{x.text}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (t.engine === "message") {
    return (
      <div className={box}>
        {intro && <p className="text-[15px] text-muted">{intro}</p>}
        <div className="mt-3 grid grid-cols-2 gap-2" aria-hidden>
          {["생일 축하해! 🎉", "늘 고마워요 💛"].map((m, i) => (
            <span
              key={m}
              className={cn(
                "rounded-[14px] p-3 text-sm shadow-sm",
                i === 0 ? "-rotate-1 bg-[#FFE6DA]" : "rotate-1 bg-[#FFF3C4]",
              )}
            >
              {m}
            </span>
          ))}
        </div>
      </div>
    );
  }
  return (
    <p className={cn(box, "text-[15px] text-muted")}>
      {withPeriod(t.description)} 아래 ‘미리 써 보기’로 직접 눌러 볼 수 있어요. 여기서 한 일은
      저장되지 않아요.
    </p>
  );
}

/** 어느 공간에 넣을지: 이 앱과 같은 종류의 공간을 위로, 넣을 수 없는 공개 공간은 흐리게. 맨 아래 새 공간. */
function PickSpaceSheet(props: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  template: Template;
  onPick: (s: Space) => void;
  onNew: () => void;
}) {
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!props.open || spaces) return;
    api.spaces
      .list()
      .then((r) => setSpaces(r.spaces))
      .catch((e) => setErr(errorText(e)));
  }, [props.open, spaces]);

  const cat = props.template.category;
  const sorted = spaces
    ? [...spaces].sort((a, b) => Number(b.kind === cat) - Number(a.kind === cat))
    : [];

  return (
    <AlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="fixed inset-0 z-40 bg-[rgb(41_37_36/0.45)] motion-safe:animate-[ok-fade-in_.18s_ease-out]"
          onClick={() => props.onOpenChange(false)}
        />
        <AlertDialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-2.5 text-ink shadow-[0_-8px_32px_rgb(41_37_36/0.18)] motion-safe:animate-[ok-sheet-up_.24s_cubic-bezier(.2,.8,.2,1)]">
          <div aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-line" />
          <div className="mt-3 flex items-center">
            <AlertDialog.Title className="flex-1 font-display text-[25px] leading-tight">
              어느 공간에 넣을까요?
            </AlertDialog.Title>
            <AlertDialog.Cancel asChild>
              <button
                type="button"
                aria-label="닫기"
                className="flex size-10 items-center justify-center rounded-full bg-[#F3EBE1] text-ink hover:bg-[#EADFD2] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
              >
                <X size={20} weight="bold" />
              </button>
            </AlertDialog.Cancel>
          </div>
          <AlertDialog.Description className="mt-1 text-[15px] text-muted">
            ‘{props.template.name}’을 넣을 공간을 골라요.
          </AlertDialog.Description>
          {err && (
            <div className="mt-3">
              <ErrorNote>{err}</ErrorNote>
            </div>
          )}
          {spaces === null && !err ? (
            <Loading />
          ) : (
            <ul className="mt-4 space-y-2">
              {sorted.map((s) => {
                const ok = templateFitsSpace(props.template, s.kind);
                return (
                  <li key={s.id}>
                    <button
                      type="button"
                      disabled={!ok}
                      onClick={() => props.onPick(s)}
                      className="flex w-full items-center gap-3 rounded-[18px] border border-line p-3 text-left transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
                    >
                      <KindBadge kind={s.kind} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold">{s.name}</span>
                        <span className="block text-[13px] text-muted">
                          {ok
                            ? `${SPACE_KIND_LABEL[s.kind]} · 앱 ${s.appCount}개`
                            : "공개 공간에는 넣을 수 없는 앱이에요"}
                        </span>
                      </span>
                      {ok && <CaretRight size={18} className="text-muted" />}
                    </button>
                  </li>
                );
              })}
              <li>
                <button
                  type="button"
                  onClick={props.onNew}
                  className="flex w-full items-center gap-3 rounded-[18px] border-2 border-dashed border-[#E2D5C5] p-3 text-left text-[15px] font-semibold transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                >
                  <span className="flex size-10 items-center justify-center rounded-full bg-accent text-white">
                    <Plus size={20} weight="bold" />
                  </span>
                  새 공간 만들어 넣기
                </button>
              </li>
            </ul>
          )}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

function KindBadge(props: { kind: SpaceKind }) {
  const I = SPACE_KIND_ICON[props.kind];
  const tint = SPACE_KIND_TINT[props.kind];
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-10 shrink-0 items-center justify-center rounded-full",
        tint.bg,
        tint.fg,
      )}
    >
      <I size={20} weight="fill" />
    </span>
  );
}

/** 사용자가 쓴 한 줄 소개는 마침표 없이 끝나기도 해서, 뒤 문장과 붙지 않게 마침표를 채워요. */
function withPeriod(s: string) {
  return /[.!?。…~)]$/.test(s.trim()) ? s : `${s.trim()}.`;
}
