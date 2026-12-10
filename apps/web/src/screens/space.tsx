import type { AppSummary, Me, Space, SpaceMember } from "@ourkit/schema";
import {
  CaretRight,
  Copy,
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
import { surpriseWaitText } from "../lib/surprise";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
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
                <li key={a.id} className="relative">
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
                </li>
              ),
            )}
          </ul>
        )}
      </section>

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
            <KakaoShareButton url={inviteUrl} className="mt-3" />
            <div className={cn("mt-2 grid gap-2", canNativeShare() && "grid-cols-2")}>
              <Button
                variant="secondary"
                onClick={async () => {
                  if (await copyText(inviteUrl)) toast("초대 링크를 복사했어요");
                }}
              >
                <Copy size={18} /> 복사
              </Button>
              {canNativeShare() && (
                <Button
                  onClick={async () => {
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
          <Button variant="secondary" className="mt-3 w-full" onClick={invite}>
            <UserPlus size={18} /> 초대 링크 만들기
          </Button>
        )}
      </section>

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
