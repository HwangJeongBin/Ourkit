import {
  type AppSummary,
  GroupSpaceKind,
  type Me,
  SPACE_KIND_LABEL,
  type Space,
  type SpaceMember,
  type SpacePage,
  isGroupSpace,
} from "@ourkit/schema";
import {
  CaretRight,
  Copy,
  Eye,
  Globe,
  LinkSimple,
  Plus,
  ShareNetwork,
  SignOut,
  UserPlus,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { ENGINE_LABEL } from "../engines";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { canNativeShare, copyText, shareOrCopy } from "../lib/share";
import { SPACE_KIND_HINT } from "../lib/space-kind";
import { surpriseWaitText } from "../lib/surprise";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Choice } from "../ui/choice";
import { Confirm } from "../ui/confirm";
import { KakaoShareButton } from "../ui/kakao-share-button";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { PushBanner, PushMuteButton } from "../ui/push";
import { useToast } from "../ui/toast";
import { AppMenuButton } from "./delete-app";

export function SpaceScreen(props: { spaceId: string; me: Me }) {
  const toast = useToast();
  const [space, setSpace] = useState<Space | null>(null);
  const [members, setMembers] = useState<SpaceMember[]>([]);
  const [apps, setApps] = useState<AppSummary[]>([]);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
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
      .catch((e) => setErr(errorText(e)));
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
      setErr(errorText(e));
    }
  };

  if (err && !space) {
    return (
      <Page>
        <TopBar back="/" />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!space) return <Loading />;
  return (
    <Page>
      <TopBar back="/" title={space.name} right={<PushMuteButton kind="space" id={space.id} />} />
      {err && <ErrorNote>{err}</ErrorNote>}
      <PushBanner />

      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-xl">앱</h2>
          <Button asChild size="sm">
            <Link to={`/s/${space.id}/new`}>
              <Plus size={16} weight="bold" /> 새 앱 만들기
            </Link>
          </Button>
        </div>
        {apps.length === 0 ? (
          <Card className="mt-3 text-center text-[15px] text-muted">
            아직 앱이 없어요. 템플릿으로 첫 앱을 만들어 보세요!
          </Card>
        ) : (
          <ul className="mt-3 space-y-2">
            {apps.map((a) =>
              a.surprise?.forMe ? (
                <li key={a.id}>
                  {/* 깜짝 숨김의 주인공: 열어 볼 수 없고 언제 열리는지만 */}
                  <Card className="flex items-center gap-3" aria-disabled="true">
                    <span aria-hidden="true" className="text-2xl">
                      🎁
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{a.title}</span>
                      <span className="text-sm text-muted">
                        {surpriseWaitText(a.surprise.revealAt)}
                      </span>
                    </span>
                  </Card>
                </li>
              ) : (
                <li key={a.id}>
                  <div className="relative">
                    <Link to={`/a/${a.id}`} className="block">
                      <Card
                        className={cn(
                          "flex items-center gap-3 hover:bg-bg",
                          a.myRole !== "member" && "pr-14",
                        )}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{a.title}</span>
                          <span className="flex items-center gap-1.5 text-sm text-muted">
                            {ENGINE_LABEL[a.engine]}
                            {a.surprise && <span>· 🎁 깜짝 준비 중</span>}
                            {a.linkEnabled && (
                              <span className="inline-flex items-center gap-0.5 text-accent">
                                · <LinkSimple size={14} /> 링크 공유 중
                              </span>
                            )}
                          </span>
                        </span>
                        {a.myRole === "member" && <CaretRight size={18} className="text-muted" />}
                      </Card>
                    </Link>
                    {/* 링크 밖에 두어 메뉴를 눌러도 앱이 열리지 않게 */}
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                      <AppMenuButton
                        app={a}
                        onRemoved={() => setApps((xs) => xs.filter((x) => x.id !== a.id))}
                      />
                    </div>
                  </div>
                  {!isGroupSpace(space.kind) && <PublicLinkRow app={a} />}
                </li>
              ),
            )}
          </ul>
        )}
      </section>

      {isGroupSpace(space.kind) ? (
        <section className="mt-8">
          <h2 className="text-xl">
            멤버 <span className="font-sans text-base text-muted">{space.memberCount}명</span>
          </h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {members.map((m) => (
              <li key={m.userId} className="rounded-full bg-surface px-3 py-1.5 text-sm shadow-sm">
                {m.displayName}
                {m.role === "owner" && <span className="text-muted"> · 소유자</span>}
                {m.userId === props.me.id && <span className="text-accent"> · 나</span>}
              </li>
            ))}
          </ul>
          {inviteUrl ? (
            <div className="mt-3 rounded-lg bg-surface p-3 shadow-sm">
              <p className="break-all text-sm" data-testid="invite-url">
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
                  variant="secondary"
                  onClick={async () => {
                    track({ name: "invite_copy", props: { via: "copy" } });
                    if (await copyText(inviteUrl)) toast("초대 링크를 복사했어요");
                  }}
                >
                  <Copy size={18} /> 복사
                </Button>
                {canNativeShare() && (
                  <Button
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
          ) : (
            <>
              {/* 첫 앱을 만들었는데 아직 혼자면 초대를 권함: 들어온 사람이 빈 공간이 아니라 앱을 봄 */}
              {space.memberCount === 1 && apps.length > 0 && (
                <p className="mt-3 text-[15px]">
                  이제 함께 쓸 사람을 불러 보세요. 링크를 받은 사람이 들어오면 바로 같이 써요.
                </p>
              )}
              <Button
                variant={space.memberCount === 1 && apps.length > 0 ? "default" : "secondary"}
                className="mt-3 w-full"
                onClick={invite}
              >
                <UserPlus size={18} /> 초대 링크 만들기
              </Button>
            </>
          )}
        </section>
      ) : (
        <PublicPageSection space={space} onError={setErr} />
      )}

      <SpaceKindSection space={space} onChange={setSpace} onError={setErr} />

      <div className="mt-10 text-center">
        <Confirm
          trigger={
            <Button variant="ghost" size="sm" className="text-muted">
              <SignOut size={16} /> 공간 나가기
            </Button>
          }
          title="이 공간에서 나갈까요?"
          description="내가 쓴 기록은 '나간 멤버'로 남고, 내가 만든 앱은 공간 소유자에게 넘어가요."
          confirmLabel="나가기"
          danger
          onConfirm={leave}
        />
      </div>
    </Page>
  );
}

/**
 * 공개 공간 대표 페이지(/p/…): 앱을 한 페이지에 모아 링크 하나로 알림.
 * 처음엔 꺼져 있고 소유자가 만들어야 생깁니다(앱 목록이 한꺼번에 드러나므로).
 */
function PublicPageSection(props: { space: Space; onError: (e: string) => void }) {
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
    <section className="mt-8" aria-label="공개 페이지">
      <h2 className="text-xl">공개 페이지</h2>
      <p className="mt-1 text-sm text-muted">
        링크가 켜진 앱을 한 페이지에 모아요. 인스타그램 프로필 같은 곳에 주소 하나만 붙여 두면
        누구나 골라서 참여해요. 공개 공간은 초대 없이 앱마다 링크로 참여해요.
      </p>
      {page &&
        (url ? (
          <div className="mt-3 rounded-lg bg-surface p-3 shadow-sm">
            <p className="break-all text-sm" data-testid="page-url">
              {url}
            </p>
            <div
              className={cn("mt-3 grid gap-2", canNativeShare() ? "grid-cols-3" : "grid-cols-2")}
            >
              <Button
                variant="secondary"
                onClick={async () => {
                  toast(
                    (await copyText(url)) ? "공개 페이지 주소를 복사했어요" : "복사하지 못했어요",
                  );
                }}
              >
                <Copy size={18} /> 복사
              </Button>
              {canNativeShare() && (
                <Button
                  onClick={async () => {
                    const note = await shareOrCopy(url, space.name);
                    if (note) toast(note);
                  }}
                >
                  <ShareNetwork size={18} /> 공유
                </Button>
              )}
              <Button asChild variant="secondary">
                <Link to={new URL(url).pathname}>
                  <Eye size={18} /> 보기
                </Link>
              </Button>
            </div>
            {isOwner && (
              <div className="mt-2 flex justify-end gap-1">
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
          </div>
        ) : (
          isOwner && (
            <Button
              variant="secondary"
              className="mt-3 w-full"
              disabled={busy}
              onClick={() => set(true)}
            >
              <Globe size={18} /> 공개 페이지 만들기
            </Button>
          )
        ))}
    </section>
  );
}

/** 공개 공간 앱 카드 아래: 링크로 참여한 사람 수와 링크 복사·공유. */
function PublicLinkRow(props: { app: AppSummary }) {
  const toast = useToast();
  const { app } = props;
  const url = app.linkUrl;
  return (
    <div
      className="mx-1 flex items-center gap-2 rounded-b-lg bg-surface/60 px-3 py-2"
      data-testid="public-link-row"
    >
      <span className="min-w-0 flex-1 text-sm text-muted">
        {url ? `링크로 참여한 사람 ${app.participantCount ?? 0}명` : "링크가 꺼져 있어요"}
      </span>
      {url ? (
        <>
          <Button
            size="sm"
            variant="secondary"
            aria-label={`${app.title} 링크 복사`}
            onClick={async () => {
              toast((await copyText(url)) ? "링크를 복사했어요" : "복사하지 못했어요");
            }}
          >
            <Copy size={16} /> 복사
          </Button>
          {canNativeShare() && (
            <Button
              size="sm"
              aria-label={`${app.title} 링크 공유`}
              onClick={async () => {
                const note = await shareOrCopy(url, app.title);
                if (note) toast(note);
              }}
            >
              <ShareNetwork size={16} /> 공유
            </Button>
          )}
        </>
      ) : (
        app.myRole !== "member" && (
          <Button asChild size="sm" variant="secondary">
            <Link to={`/a/${app.id}/share`}>
              <LinkSimple size={16} /> 링크 켜기
            </Link>
          </Button>
        )
      )}
    </div>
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
    <section className="mt-8">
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
      {editing && (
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
      )}
    </section>
  );
}
