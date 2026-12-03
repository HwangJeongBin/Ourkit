import type { AppSummary, Me, Space, SpaceMember } from "@ourkit/schema";
import { CaretRight, Copy, LinkSimple, Plus, SignOut } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { ENGINE_LABEL } from "../engines";
import { errorText } from "../lib/errors";
import { copyText } from "../lib/share";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Confirm } from "../ui/confirm";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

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
      setInviteUrl(url);
      if (await copyText(url)) toast("초대 링크를 복사했어요");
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
      <TopBar back="/" title={space.name} />
      {err && <ErrorNote>{err}</ErrorNote>}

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
            {apps.map((a) => (
              <li key={a.id}>
                <Link to={`/a/${a.id}`} className="block">
                  <Card className="flex items-center gap-3 hover:bg-bg">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{a.title}</span>
                      <span className="flex items-center gap-1.5 text-sm text-muted">
                        {ENGINE_LABEL[a.engine]}
                        {a.linkEnabled && (
                          <span className="inline-flex items-center gap-0.5 text-accent">
                            · <LinkSimple size={14} /> 링크 공유 중
                          </span>
                        )}
                      </span>
                    </span>
                    <CaretRight size={18} className="text-muted" />
                  </Card>
                </Link>
              </li>
            ))}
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
        <Button variant="secondary" className="mt-3 w-full" onClick={invite}>
          <Copy size={18} /> 초대 링크 만들기
        </Button>
        {inviteUrl && (
          <p className="mt-2 break-all rounded-md bg-surface px-3 py-2 text-sm">
            {inviteUrl}
            <span className="block text-xs text-muted">7일 동안 쓸 수 있어요.</span>
          </p>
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
