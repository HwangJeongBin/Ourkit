import { OurkitApiError } from "@ourkit/client";
import {
  type AppSummary,
  GroupSpaceKind,
  type Me,
  SPACE_KIND_LABEL,
  type Space,
  type SpaceMember,
  type SpacePage,
  TEMPLATES,
  isGroupSpace,
} from "@ourkit/schema";
import {
  ArrowLeft,
  CaretRight,
  Copy,
  Eye,
  GearSix,
  Globe,
  ListBullets,
  Plus,
  ShareNetwork,
  SignOut,
  SquaresFour,
  Storefront,
  User,
  UserPlus,
  X,
} from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { ENGINE_LABEL } from "../engines";
import { appTint } from "../lib/app-tint";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { canNativeShare, copyText, shareOrCopy } from "../lib/share";
import { SPACE_KIND_HINT, SPACE_KIND_ICON } from "../lib/space-kind";
import { SPACE_KIND_TINT } from "../lib/space-kind-style";
import { surpriseWaitText } from "../lib/surprise";
import { cameByTab, forgetTabs } from "../lib/tabs";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Choice } from "../ui/choice";
import { Confirm } from "../ui/confirm";
import { KakaoShareButton } from "../ui/kakao-share-button";
import { CARD_COLS, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { PushBanner, PushMuteButton } from "../ui/push";
import { useToast } from "../ui/toast";
import { AppMenuButton } from "./delete-app";
import { storeUrl } from "./store";
import { THUMB_H, THUMB_W, thumbUrl } from "./store-parts";

/** 시안(2026-12-13 공간 화면)의 둥근 아이콘 버튼 */
const ROUND_BTN =
  "inline-flex size-10 items-center justify-center rounded-full text-ink transition hover:bg-white/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";
const META = "text-[13px] text-[#5F5752]";

export function SpaceScreen(props: { spaceId: string; me: Me }) {
  const [space, setSpace] = useState<Space | null>(null);
  const [members, setMembers] = useState<SpaceMember[]>([]);
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.spaces.get(props.spaceId),
      api.spaces.members(props.spaceId),
      api.apps.list(props.spaceId),
    ])
      .then(([s, m, a]) => {
        setSpace(s);
        setMembers(m.members);
        setApps(a.apps);
      })
      .catch((e) => {
        // 탭이 기억해 둔 공간이 그새 없어졌거나 나왔으면 홈으로(결정 2026-12-15)
        if (cameByTab() && e instanceof OurkitApiError && (e.status === 403 || e.status === 404)) {
          forgetTabs("home");
          navigate("/", { replace: true });
          return;
        }
        setErr(errorText(e));
      });
  }, [props.spaceId]);
  useEffect(() => load(), [load]);

  const invite = async () => {
    try {
      const url = (await api.spaces.createInvite(props.spaceId)).url;
      // 서버를 다녀온 뒤라 공유 시트는 막힐 수 있어(사용자 동작 직후가 아님) 아래 버튼으로 엽니다.
      setInviteUrl(url);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const leave = async () => {
    try {
      await api.spaces.leave(props.spaceId);
      navigate("/", { replace: true });
    } catch (e) {
      setSettingsOpen(false);
      setErr(errorText(e));
    }
  };

  if (err && !space) {
    return (
      <Page nav>
        <TopBar back="/" />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!space) {
    return (
      <Page wide nav>
        <Loading />
      </Page>
    );
  }
  const group = isGroupSpace(space.kind);
  return (
    <Page wide nav>
      <SpaceHeader space={space} onSettings={() => setSettingsOpen(true)}>
        {group ? (
          <MembersRow
            space={space}
            members={members}
            me={props.me}
            // 첫 앱을 만들었는데 아직 혼자면 초대를 권함: 들어온 사람이 빈 공간이 아니라 앱을 봄
            nudge={space.memberCount === 1 && apps.length > 0}
            inviteUrl={inviteUrl}
            onInvite={invite}
          />
        ) : (
          <PublicPageCard space={space} onError={setErr} />
        )}
      </SpaceHeader>

      <div className="mt-4 space-y-3 empty:hidden">
        {err && <ErrorNote>{err}</ErrorNote>}
        <PushBanner />
      </div>

      <AppsSection
        space={space}
        apps={apps}
        onRemoved={(id) => setApps((xs) => xs.filter((x) => x.id !== id))}
      />

      <SpaceSettingsSheet
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        space={space}
        onChange={setSpace}
        onError={(m) => {
          setSettingsOpen(false);
          setErr(m);
        }}
        onLeave={leave}
      />
    </Page>
  );
}

/** 종류 색으로 칠한 위쪽: 뒤로·알림·설정, 종류 알약, 공간 이름, 그 아래(멤버 또는 공개 페이지) */
function SpaceHeader(props: {
  space: Space;
  onSettings: () => void;
  children: ReactNode;
}) {
  const { space } = props;
  const tint = SPACE_KIND_TINT[space.kind];
  const KindIcon = SPACE_KIND_ICON[space.kind];
  return (
    <header
      className={cn("relative -mx-4 -mt-2 overflow-hidden rounded-b-[30px] px-4 pb-5", tint.bg)}
    >
      {/* 스토어 머리처럼 은은한 빛 두 점 */}
      <span
        aria-hidden
        className="pointer-events-none absolute -right-12 -top-16 size-48 rounded-full bg-white/45 blur-2xl"
      />
      <span
        aria-hidden
        className="pointer-events-none absolute -bottom-20 -left-10 size-40 rounded-full bg-white/30 blur-2xl"
      />
      <div className="relative -mx-2 flex h-14 items-center gap-1">
        <Link to="/" aria-label="뒤로" className={ROUND_BTN}>
          <ArrowLeft size={22} />
        </Link>
        <span className="flex-1" />
        <PushMuteButton kind="space" id={space.id} />
        <button
          type="button"
          aria-label="공간 설정"
          className={ROUND_BTN}
          onClick={props.onSettings}
        >
          <GearSix size={22} />
        </button>
      </div>
      <span
        data-testid="space-kind"
        className={cn(
          "relative inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[13px] font-semibold",
          tint.fg,
        )}
      >
        <KindIcon size={14} weight="fill" aria-hidden />
        {isGroupSpace(space.kind)
          ? `${SPACE_KIND_LABEL[space.kind]} 공간`
          : "공개 공간 · 링크로 누구나"}
      </span>
      <h1 className="relative mt-2 break-keep font-display text-[34px] leading-[1.15]">
        {space.name}
      </h1>
      <div className="relative">{props.children}</div>
    </header>
  );
}

/** 함께 쓰는 공간: 멤버 얼굴 겹침·이름, 초대 버튼, 만든 초대 링크 */
function MembersRow(props: {
  space: Space;
  members: SpaceMember[];
  me: Me;
  nudge: boolean;
  inviteUrl: string | null;
  onInvite: () => void;
}) {
  const toast = useToast();
  const { space, members, inviteUrl } = props;
  const tint = SPACE_KIND_TINT[space.kind];
  const shown = members.slice(0, 4);
  const names = members
    .map((m) => (m.userId === props.me.id ? `${m.displayName}(나)` : m.displayName))
    .join(", ");
  const nudge = props.nudge && !inviteUrl;
  return (
    <>
      <div className="mt-4 flex items-center gap-3">
        <span aria-hidden className="flex shrink-0">
          {shown.map((m, i) => (
            <span
              key={m.userId}
              className={cn(
                "flex size-[34px] items-center justify-center rounded-full border-2 border-white bg-white/80",
                tint.fg,
                i > 0 && "-ml-2.5",
              )}
            >
              <User size={17} weight="fill" />
            </span>
          ))}
          {members.length > shown.length && (
            <span className="-ml-2.5 flex size-[34px] items-center justify-center rounded-full border-2 border-white bg-white text-[12px] font-bold text-[#5F5752]">
              +{members.length - shown.length}
            </span>
          )}
        </span>
        <p className="min-w-0 flex-1 truncate text-[14px] text-[#5F5752]">
          <span className="sr-only">멤버 {space.memberCount}명: </span>
          {names}
        </p>
        {!inviteUrl && (
          <button
            type="button"
            aria-label="초대 링크 만들기"
            onClick={props.onInvite}
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              nudge ? "bg-accent text-white" : "bg-white text-ink",
            )}
          >
            <UserPlus size={17} weight="bold" /> 초대
          </button>
        )}
      </div>
      {nudge && (
        <p className="mt-3 text-[14px] text-[#5F5752]">
          이제 함께 쓸 사람을 불러 보세요. 링크를 받은 사람이 들어오면 바로 같이 써요.
        </p>
      )}
      {inviteUrl && (
        <div className="mt-4 rounded-[22px] bg-white p-4">
          <p className="break-all text-[13px]" data-testid="invite-url">
            {inviteUrl}
          </p>
          <p className="mt-0.5 text-xs text-muted">7일 동안 쓸 수 있어요.</p>
          <KakaoShareButton
            url={inviteUrl}
            className="mt-3"
            onShare={() => track({ name: "invite_share", props: { via: "kakao" } })}
          />
          <div className={cn("mt-2 grid gap-2", canNativeShare() && "grid-cols-2")}>
            <Button
              className="rounded-full bg-[#F3EBE1] text-ink hover:bg-[#EADFD2]"
              onClick={async () => {
                track({ name: "invite_copy", props: { via: "copy" } });
                if (await copyText(inviteUrl)) toast("초대 링크를 복사했어요");
              }}
            >
              <Copy size={18} /> 복사
            </Button>
            {canNativeShare() && (
              <Button
                className="rounded-full"
                onClick={async () => {
                  track({ name: "invite_share", props: { via: "share" } });
                  const note = await shareOrCopy(inviteUrl, `${space.name}에 초대할게요`);
                  if (note) toast(note);
                }}
              >
                <ShareNetwork size={18} /> 공유하기
              </Button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

/**
 * 공개 공간 대표 페이지(/p/…): 앱을 한 페이지에 모아 링크 하나로 알림.
 * 처음엔 꺼져 있고 소유자가 만들어야 생깁니다(앱 목록이 한꺼번에 드러나므로).
 */
function PublicPageCard(props: { space: Space; onError: (e: string) => void }) {
  const toast = useToast();
  const { space, onError } = props;
  const [page, setPage] = useState<SpacePage | null>(null);
  const [busy, setBusy] = useState(false);
  const isOwner = space.myRole === "owner";
  useEffect(() => {
    api.spaces.page
      .get(space.id)
      .then(setPage)
      .catch((e) => onError(errorText(e)));
  }, [space.id, onError]);

  const set = async (enabled: boolean, regenerate = false) => {
    setBusy(true);
    try {
      setPage(await api.spaces.page.set(space.id, { enabled, regenerate }));
      if (regenerate) toast("새 주소로 바꿨어요. 예전 주소는 더 열리지 않아요");
    } catch (e) {
      onError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const url = page?.url ?? null;
  return (
    <section className="mt-4 rounded-[22px] bg-white p-4" aria-label="공개 페이지">
      <h2 className="flex items-center gap-1.5 font-sans text-[14px] font-bold">
        <Globe size={16} weight="bold" className="text-[#1D5FD1]" aria-hidden /> 내 공개 페이지
      </h2>
      {url ? (
        <>
          <p className="mt-1 break-all text-[13px] text-[#5F5752]" data-testid="page-url">
            {url}
          </p>
          <div className={cn("mt-3 grid gap-2", canNativeShare() ? "grid-cols-3" : "grid-cols-2")}>
            <Button
              size="sm"
              className="rounded-full bg-[#F3EBE1] text-ink hover:bg-[#EADFD2]"
              onClick={async () => {
                toast(
                  (await copyText(url)) ? "공개 페이지 주소를 복사했어요" : "복사하지 못했어요",
                );
              }}
            >
              <Copy size={16} /> 복사
            </Button>
            {canNativeShare() && (
              <Button
                size="sm"
                className="rounded-full"
                onClick={async () => {
                  const note = await shareOrCopy(url, space.name);
                  if (note) toast(note);
                }}
              >
                <ShareNetwork size={16} /> 공유
              </Button>
            )}
            <Button asChild size="sm" variant="secondary" className="rounded-full">
              <Link to={new URL(url).pathname}>
                <Eye size={16} /> 보기
              </Link>
            </Button>
          </div>
          {isOwner && (
            <div className="mt-1 flex justify-end gap-1">
              <Confirm
                trigger={
                  <Button variant="ghost" size="sm" className="text-muted" disabled={busy}>
                    새 주소로 바꾸기
                  </Button>
                }
                title="공개 페이지 주소를 바꿀까요?"
                description="예전 주소로는 더 열리지 않아요. 앱마다의 참여 링크는 그대로예요."
                confirmLabel="바꾸기"
                onConfirm={() => set(true, true)}
              />
              <Confirm
                trigger={
                  <Button variant="ghost" size="sm" className="text-muted" disabled={busy}>
                    끄기
                  </Button>
                }
                title="공개 페이지를 끌까요?"
                description="주소로 들어와도 열리지 않아요. 앱마다의 참여 링크는 그대로예요."
                confirmLabel="끄기"
                onConfirm={() => set(false)}
              />
            </div>
          )}
        </>
      ) : (
        <>
          <p className="mt-1 text-[13px] leading-relaxed text-[#5F5752]">
            공개 공간은 초대 없이 앱마다 링크로 참여해요. 링크가 켜진 앱을 한 페이지에 모으면
            인스타그램 프로필 같은 곳에 주소 하나만 붙여 두면 돼요.
          </p>
          {page && isOwner && (
            <Button
              size="sm"
              className="mt-3 w-full rounded-full"
              disabled={busy}
              onClick={() => set(true)}
            >
              <Globe size={16} /> 공개 페이지 만들기
            </Button>
          )}
        </>
      )}
    </section>
  );
}

type AppView = "list" | "grid";
const VIEW_KEY = "ourkit.spaceAppView";

/** 앱 보기 방식(행·그리드). 기본은 앱 첫 화면이 보이는 그리드, 고르면 기기에 기억합니다. */
function useAppView(): [AppView, (v: AppView) => void] {
  const [view, setView] = useState<AppView>(() => {
    try {
      return window.localStorage.getItem(VIEW_KEY) === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });
  const change = (v: AppView) => {
    setView(v);
    try {
      window.localStorage.setItem(VIEW_KEY, v);
    } catch {
      // 저장소를 못 쓰면 이번에만 바꿈
    }
  };
  return [view, change];
}

const VIEWS = [
  { id: "list", label: "행으로 보기", Icon: ListBullets },
  { id: "grid", label: "그리드로 보기", Icon: SquaresFour },
] as const;

/** 보기 방식 고르기: 기기 기본 라디오라 화살표 키로도 바뀝니다. */
function ViewToggle(props: { value: AppView; onChange: (v: AppView) => void }) {
  return (
    <fieldset className="flex rounded-full bg-[#F3EBE1] p-0.5">
      <legend className="sr-only">보기 방식</legend>
      {VIEWS.map(({ id, label, Icon }) => {
        const on = props.value === id;
        return (
          <label
            key={id}
            title={label}
            className={cn(
              "relative flex size-8 items-center justify-center rounded-full transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/50",
              on ? "bg-white text-ink shadow-sm" : "text-[#8A817A] hover:text-ink",
            )}
          >
            <input
              type="radio"
              name="space-app-view"
              value={id}
              checked={on}
              onChange={() => props.onChange(id)}
              // 칸 전체를 덮는 투명한 라디오: 눌러도, 화살표 키로도 바뀜
              className="absolute inset-0 cursor-pointer appearance-none rounded-full opacity-0"
            />
            <span className="sr-only">{label}</span>
            <Icon size={17} weight={on ? "bold" : "regular"} aria-hidden />
          </label>
        );
      })}
    </fieldset>
  );
}

function AppsSection(props: {
  space: Space;
  apps: AppSummary[];
  onRemoved: (id: string) => void;
}) {
  const { space, apps } = props;
  const [view, setView] = useAppView();
  const pub = !isGroupSpace(space.kind);
  return (
    <section className="mt-6" aria-labelledby="space-apps">
      <div className="flex items-center gap-2">
        <h2 id="space-apps" className="text-[19px]">
          앱
        </h2>
        <span className="rounded-full bg-[#F3EBE1] px-2 py-0.5 text-[13px] font-semibold text-[#5F5752]">
          {apps.length}
        </span>
        <span className="flex-1" />
        {apps.length > 0 && <ViewToggle value={view} onChange={setView} />}
        <Link
          to={`/s/${space.id}/new`}
          aria-label="새 앱 만들기"
          className="inline-flex h-9 items-center gap-1 rounded-full bg-accent px-3.5 text-[14px] font-semibold text-white transition hover:bg-accent/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus size={15} weight="bold" /> 새 앱
        </Link>
      </div>
      {apps.length === 0 ? (
        <EmptyApps space={space} />
      ) : view === "grid" ? (
        <ul className={cn("mt-3 grid gap-3", CARD_COLS)}>
          {apps.map((a) => (
            <li key={a.id}>
              <AppTile app={a} pub={pub} onRemoved={() => props.onRemoved(a.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {apps.map((a) => (
            <li key={a.id}>
              <AppRow app={a} pub={pub} onRemoved={() => props.onRemoved(a.id)} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 앱을 여는 링크: 카드 전체를 덮어 어디를 눌러도 열리고, 버튼(z-10)은 그 위에 둡니다. */
const COVER_LINK =
  "after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-accent/50";

function AppRow(props: { app: AppSummary; pub: boolean; onRemoved: () => void }) {
  const { app, pub } = props;
  const tint = appTint(app);
  const forMe = !!app.surprise?.forMe;
  return (
    <div
      className="relative flex items-center gap-3 rounded-[20px] border border-line bg-surface p-3 shadow-sm transition hover:shadow-md"
      data-testid={pub ? "public-link-row" : undefined}
      aria-disabled={forMe || undefined}
    >
      <span
        aria-hidden
        className="flex size-[52px] shrink-0 items-center justify-center rounded-[17px] text-[27px]"
        style={{ background: tint.bg }}
      >
        {tint.emoji}
      </span>
      <span className="min-w-0 flex-1">
        {forMe ? (
          <span className="block truncate text-[16px] font-bold">{app.title}</span>
        ) : (
          <Link
            to={`/a/${app.id}`}
            className={cn("block truncate text-[16px] font-bold after:rounded-[20px]", COVER_LINK)}
          >
            {app.title}
          </Link>
        )}
        <span className={cn("mt-0.5 flex min-w-0 items-center gap-1.5", META)}>
          {forMe && app.surprise ? (
            // 깜짝 숨김의 주인공: 열어 볼 수 없고 언제 열리는지만
            <span className="truncate">{surpriseWaitText(app.surprise.revealAt)}</span>
          ) : pub ? (
            <LinkStatus app={app} long />
          ) : (
            <>
              <span className="truncate">{ENGINE_LABEL[app.engine]}</span>
              {app.surprise && <SurpriseChip />}
              {app.linkEnabled && !app.surprise && (
                <span className="shrink-0 text-accent">· 링크 공유 중</span>
              )}
            </>
          )}
        </span>
      </span>
      {!forMe && (
        <span className="relative z-10 flex shrink-0 items-center gap-1">
          {pub && <LinkAction app={app} size="row" />}
          <AppMenuButton app={app} onRemoved={props.onRemoved} />
          {!pub && app.myRole === "member" && (
            <CaretRight size={18} className="mr-1 text-[#A8A29E]" aria-hidden />
          )}
        </span>
      )}
    </div>
  );
}

/**
 * 템플릿으로 만든 앱의 첫 화면 사진: 스토어에 이미 있는 정적 파일을 그대로 씁니다(결정 2026-12-14).
 * 앱마다 새로 찍지 않아 DB·저장 공간을 쓰지 않습니다. 직접 만든 앱·스토어에 올라온 앱(u-…)·깜짝 주인공은 이모지.
 * 템플릿이 다른 엔진으로 바뀐 뒤의 옛 앱(예: qna 였던 couple-questions)도 사진이 맞지 않아 이모지.
 */
function appThumbSrc(app: AppSummary): string | null {
  if (app.surprise?.forMe || !app.templateId || app.templateId.startsWith("u-")) return null;
  const tpl = TEMPLATES.find((t) => t.id === app.templateId);
  if (tpl && tpl.engine !== app.engine) return null;
  return thumbUrl(app.templateId);
}

/** 그리드 카드: 스토어 카드처럼 위는 앱 색 바탕에 첫 화면이 살짝 올라온 모습, 아래는 이름과 상태 */
function AppTile(props: { app: AppSummary; pub: boolean; onRemoved: () => void }) {
  const { app, pub } = props;
  const tint = appTint(app);
  const forMe = !!app.surprise?.forMe;
  const src = appThumbSrc(app);
  const [failed, setFailed] = useState(false);
  const thumb = src !== null && !failed;
  return (
    <div
      className="group relative flex h-full flex-col overflow-hidden rounded-[20px] border border-line bg-surface shadow-sm transition hover:-translate-y-0.5 hover:shadow-md motion-reduce:hover:translate-y-0"
      data-testid={pub ? "public-link-row" : undefined}
      aria-disabled={forMe || undefined}
    >
      <span
        aria-hidden
        className={cn(
          "relative flex justify-center overflow-hidden",
          thumb ? "h-[112px] items-end px-4 pt-4" : "h-[84px] items-center",
        )}
        style={{ background: tint.bg }}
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
          <span className="text-[40px] leading-none drop-shadow-sm">{tint.emoji}</span>
        )}
      </span>
      {!forMe && (
        <span className="absolute right-1.5 top-1.5 z-10 rounded-full bg-white/85 shadow-sm backdrop-blur">
          <AppMenuButton app={app} onRemoved={props.onRemoved} />
        </span>
      )}
      <div className={cn("relative flex flex-1 flex-col p-3", thumb && "pt-6")}>
        {thumb && (
          <span
            aria-hidden
            className="absolute -top-5 left-3 flex size-10 items-center justify-center rounded-[13px] border border-line bg-white text-[22px] shadow-sm"
          >
            {tint.emoji}
          </span>
        )}
        {forMe ? (
          <span className="line-clamp-2 break-keep text-[15px] font-bold leading-snug">
            {app.title}
          </span>
        ) : (
          <Link
            to={`/a/${app.id}`}
            className={cn(
              "line-clamp-2 break-keep text-[15px] font-bold leading-snug after:rounded-[20px]",
              COVER_LINK,
            )}
          >
            {app.title}
          </Link>
        )}
        <div className="mt-auto flex min-h-8 items-center gap-1.5 pt-1.5 text-[12.5px] text-[#5F5752]">
          {forMe && app.surprise ? (
            <span>{surpriseWaitText(app.surprise.revealAt)}</span>
          ) : pub ? (
            <>
              <span className="min-w-0 flex-1 truncate">
                <LinkStatus app={app} />
              </span>
              <span className="relative z-10">
                <LinkAction app={app} size="tile" />
              </span>
            </>
          ) : (
            <>
              <span className="truncate">{ENGINE_LABEL[app.engine]}</span>
              {app.surprise && <SurpriseChip />}
              {app.linkEnabled && !app.surprise && (
                <span className="shrink-0 text-accent">· 링크</span>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** 앱이 없을 때: 스토어 머리처럼 흩어 놓은 아이콘과 두 갈래(새 앱 만들기·스토어 둘러보기) */
const EMPTY_ICONS = [
  { emoji: "💬", bg: "#FDE8EE", rotate: -10 },
  { emoji: "✅", bg: "#DFF4E7", rotate: 6 },
  { emoji: "🧠", bg: "#ECE6FF", rotate: -4 },
  { emoji: "💌", bg: "#FFE6DA", rotate: 9 },
] as const;

function EmptyApps(props: { space: Space }) {
  const { space } = props;
  const group = isGroupSpace(space.kind);
  return (
    <div className="mt-3 rounded-[24px] border border-line bg-surface p-5 text-center shadow-sm">
      <span aria-hidden className="flex justify-center">
        {EMPTY_ICONS.map((x, i) => (
          <span
            key={x.emoji}
            className={cn(
              "flex size-12 items-center justify-center rounded-[30%] border-[3px] border-white text-[24px] shadow-[0_4px_12px_rgba(70,40,30,0.10)]",
              i > 0 && "-ml-2",
            )}
            style={{ background: x.bg, transform: `rotate(${x.rotate}deg)` }}
          >
            {x.emoji}
          </span>
        ))}
      </span>
      <p className="mt-4 text-[17px] font-bold">아직 앱이 없어요</p>
      <p className="mt-1 text-[14px] leading-snug text-muted">
        {group
          ? "스토어에서 마음에 드는 앱을 골라 우리에게 맞게 바꿔 써요."
          : "링크로 누구나 참여하는 앱을 골라 첫 앱을 만들어 보세요."}
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          to={`/s/${space.id}/new`}
          className="inline-flex h-11 items-center justify-center gap-1 rounded-full bg-accent text-[15px] font-semibold text-white transition hover:bg-accent/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Plus size={16} weight="bold" aria-hidden /> 첫 앱 만들기
        </Link>
        <Link
          to={storeUrl({ spaceId: space.id })}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-[#F3EBE1] text-[15px] font-semibold text-ink transition hover:bg-[#EADFD2] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          <Storefront size={17} weight="fill" className="text-accent" aria-hidden /> 스토어 보기
        </Link>
      </div>
    </div>
  );
}

function SurpriseChip() {
  return (
    <span className="shrink-0 rounded-full bg-[#FFF3C4] px-2 py-px text-[12px] font-semibold text-[#8A6100]">
      🎁 깜짝 준비 중
    </span>
  );
}

/** 공개 공간 앱의 링크 상태: ● 링크 열림 · N명 참여 / ● 링크 꺼짐 */
function LinkStatus(props: { app: AppSummary; long?: boolean }) {
  const { app } = props;
  if (!app.linkUrl) {
    return (
      <span className="truncate">
        <span aria-hidden className="text-[#A8A29E]">
          ●
        </span>{" "}
        링크 꺼짐
      </span>
    );
  }
  return (
    <span className="truncate">
      <span aria-hidden className="text-[#2B8A3E]">
        ●
      </span>{" "}
      {props.long && "링크 열림 · "}
      {app.participantCount ?? 0}명 참여
    </span>
  );
}

/** 공개 공간 앱 링크: 휴대폰은 공유 시트, 그 밖에는 복사. 꺼져 있으면 만든 사람에게 켜기. */
function LinkAction(props: { app: AppSummary; size: "row" | "tile" }) {
  const toast = useToast();
  const { app } = props;
  const url = app.linkUrl;
  if (!url) {
    if (app.myRole === "member") return null;
    return (
      <Link
        to={`/a/${app.id}/share`}
        aria-label={`${app.title} 링크 켜기`}
        className={cn(
          "inline-flex items-center rounded-full font-semibold text-accent transition hover:bg-accent/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
          props.size === "row"
            ? "h-9 bg-accent/10 px-3.5 text-[14px]"
            : "h-8 bg-white px-3 text-[13px]",
        )}
      >
        켜기
      </Link>
    );
  }
  const share = canNativeShare();
  const Icon = share ? ShareNetwork : Copy;
  return (
    <button
      type="button"
      aria-label={`${app.title} 링크 ${share ? "공유" : "복사"}`}
      onClick={async () => {
        if (share) {
          const note = await shareOrCopy(url, app.title);
          if (note) toast(note);
        } else {
          toast((await copyText(url)) ? "링크를 복사했어요" : "복사하지 못했어요");
        }
      }}
      className={cn(
        "inline-flex items-center justify-center rounded-full transition active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        props.size === "row"
          ? "size-10 bg-accent/10 text-accent hover:bg-accent/15"
          : "size-8 bg-white text-accent hover:bg-white/80",
      )}
    >
      <Icon size={props.size === "row" ? 19 : 16} weight="bold" />
    </button>
  );
}

/** ⚙ 공간 설정: 공간 종류 바꾸기, 공간 나가기 */
function SpaceSettingsSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  space: Space;
  onChange: (s: Space) => void;
  onError: (m: string) => void;
  onLeave: () => void;
}) {
  return (
    <AlertDialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="fixed inset-0 z-40 bg-[rgb(41_37_36/0.45)] motion-safe:animate-[ok-fade-in_.18s_ease-out]"
          onClick={() => props.onOpenChange(false)}
        />
        <AlertDialog.Content className="fixed inset-x-0 bottom-0 z-50 mx-auto max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-surface px-5 pb-[calc(20px+env(safe-area-inset-bottom))] pt-2.5 text-ink shadow-[0_-8px_32px_rgb(41_37_36/0.18)] motion-safe:animate-[ok-sheet-up_.24s_cubic-bezier(.2,.8,.2,1)]">
          <div aria-hidden className="mx-auto h-1.5 w-10 rounded-full bg-line" />
          <div className="mt-3 flex items-center">
            <AlertDialog.Title className="flex-1 font-display text-[25px] leading-tight">
              공간 설정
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
          <AlertDialog.Description className="mt-1 truncate text-[15px] text-muted">
            {props.space.name}
          </AlertDialog.Description>

          <SpaceKindSection space={props.space} onChange={props.onChange} onError={props.onError} />

          <div className="mt-4 border-t border-line pt-3">
            <Confirm
              trigger={
                <Button
                  variant="ghost"
                  className="w-full justify-start text-red-600 hover:bg-red-50"
                >
                  <SignOut size={18} /> 공간 나가기
                </Button>
              }
              title="이 공간에서 나갈까요?"
              description="내가 쓴 기록은 '나간 멤버'로 남고, 내가 만든 앱은 공간 소유자에게 넘어가요."
              confirmLabel="나가기"
              danger
              onConfirm={props.onLeave}
            />
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** 공간 종류: 소유자는 함께 쓰는 공간끼리(커플·친구·모임·가족) 바꿀 수 있어요. */
function SpaceKindSection(props: {
  space: Space;
  onChange: (s: Space) => void;
  onError: (m: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const { space } = props;
  const canChange = space.myRole === "owner" && isGroupSpace(space.kind);

  const change = async (kind: GroupSpaceKind) => {
    try {
      props.onChange(await api.spaces.update(space.id, { kind }));
      setEditing(false);
    } catch (e) {
      props.onError(errorText(e));
    }
  };

  return (
    <section className="mt-5">
      <div className="flex items-center justify-between">
        <h2 className="text-xl">
          공간 종류{" "}
          <span className="font-sans text-base text-muted">{SPACE_KIND_LABEL[space.kind]}</span>
        </h2>
        {canChange && !editing && (
          <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
            바꾸기
          </Button>
        )}
      </div>
      {editing ? (
        <div className="mt-2">
          <Choice
            name="공간 종류"
            value={GroupSpaceKind.safeParse(space.kind).data ?? null}
            options={GroupSpaceKind.options.map((k) => ({
              value: k,
              label: SPACE_KIND_LABEL[k],
              hint: SPACE_KIND_HINT[k],
            }))}
            onChange={change}
          />
          <p className="mt-2 text-xs text-muted">
            종류에 맞는 템플릿을 먼저 보여 줘요. 공개 공간으로는 바꿀 수 없어요.
          </p>
        </div>
      ) : (
        <p className="mt-1 text-[13px] text-muted">{SPACE_KIND_HINT[space.kind]}</p>
      )}
    </section>
  );
}
