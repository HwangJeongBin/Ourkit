import type {
  AppDetail,
  LinkSettings,
  LinkVisibility,
  NicknameMode,
  UpdateLinkInput,
} from "@ourkit/schema";
import { ArrowsClockwise, Copy, ShareNetwork } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { themeOf } from "../engines";
import { errorText } from "../lib/errors";
import { copyText, shareUrl } from "../lib/share";
import { useAppTheme } from "../lib/theme";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Choice } from "../ui/choice";
import { Confirm } from "../ui/confirm";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { Switch } from "../ui/switch";
import { useToast } from "../ui/toast";

const VISIBILITY = [
  {
    value: "group",
    label: "그룹에서만 보기",
    hint: "링크로 들어온 사람은 자기 답만 봐요. 공간 멤버는 모두 볼 수 있어요.",
  },
  { value: "public", label: "모두에게 공개", hint: "링크로 들어온 사람도 모든 답을 봐요." },
] as const satisfies readonly { value: LinkVisibility; label: string; hint: string }[];

const NICKNAME = [
  { value: "required", label: "닉네임 꼭 받기" },
  { value: "optional", label: "닉네임은 선택", hint: "안 쓰면 '익명 1'처럼 보여요." },
  { value: "off", label: "닉네임 받지 않기", hint: "모두 '익명 1'처럼 보여요." },
] as const satisfies readonly { value: NicknameMode; label: string; hint?: string }[];

/** 공유 링크 설정. 바꾸는 건 앱을 만든 사람만, 다른 멤버는 보고 복사만 할 수 있어요. */
export function ShareScreen(props: { appId: string }) {
  const toast = useToast();
  const [app, setApp] = useState<AppDetail | null>(null);
  const [link, setLink] = useState<LinkSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.apps.get(props.appId), api.apps.link.get(props.appId)])
      .then(([a, l]) => {
        setApp(a);
        setLink(l);
      })
      .catch((e) => setErr(errorText(e)));
  }, [props.appId]);
  useAppTheme(themeOf(app?.config));

  if (!app || !link) {
    return err ? (
      <Page>
        <TopBar back={`/a/${props.appId}`} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    ) : (
      <Loading />
    );
  }

  const canEdit = app.myRole === "creator";
  const run = async (fn: () => Promise<LinkSettings>, done?: string) => {
    setBusy(true);
    setErr(null);
    try {
      setLink(await fn());
      if (done) toast(done);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const update = (patch: UpdateLinkInput) => run(() => api.apps.link.update(app.id, patch));
  const copy = async () => {
    if (link.url && (await copyText(link.url))) toast("링크를 복사했어요");
  };
  const share = async () => {
    if (!link.url) return;
    if (!(await shareUrl(link.url, app.title))) await copy();
  };
  const disabled = !canEdit || busy;

  return (
    <Page>
      <TopBar back={`/a/${app.id}`} title="링크로 공유하기" />
      {err && (
        <div className="mb-3">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      {!canEdit && (
        <p className="mb-3 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          링크 설정은 앱을 만든 사람만 바꿀 수 있어요.
        </p>
      )}

      <Card>
        <div className="flex items-center gap-3">
          <label htmlFor="link-on" className="flex-1">
            <span className="block font-semibold">링크 공유</span>
            <span className="text-sm text-muted">
              로그인하지 않은 사람도 링크만 있으면 참여할 수 있어요.
            </span>
          </label>
          <Switch
            id="link-on"
            checked={link.enabled}
            disabled={disabled}
            onCheckedChange={(enabled) =>
              update({ enabled }).then(() => toast(enabled ? "링크를 켰어요" : "링크를 껐어요"))
            }
          />
        </div>
        {link.enabled && link.url && (
          <div className="mt-4">
            <p
              data-testid="share-url"
              className="break-all rounded-md bg-bg px-3 py-2.5 font-mono text-[13px]"
            >
              {link.url}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <Button variant="secondary" onClick={copy}>
                <Copy size={18} /> 복사
              </Button>
              <Button onClick={share}>
                <ShareNetwork size={18} /> 공유하기
              </Button>
            </div>
          </div>
        )}
      </Card>

      <section className="mt-6">
        <h2 className="mb-2 font-sans text-[15px] font-semibold">공개 범위</h2>
        <Choice
          name="공개 범위"
          value={link.visibility}
          options={VISIBILITY}
          disabled={disabled}
          onChange={(visibility) => update({ visibility })}
        />
      </section>
      <section className="mt-6">
        <h2 className="mb-2 font-sans text-[15px] font-semibold">닉네임</h2>
        <Choice
          name="닉네임"
          value={link.nicknameMode}
          options={NICKNAME}
          disabled={disabled}
          onChange={(nicknameMode) => update({ nicknameMode })}
        />
      </section>

      {canEdit && link.url && (
        <div className="mt-8 text-center">
          <Confirm
            trigger={
              <Button variant="ghost" size="sm" className="text-muted" disabled={busy}>
                <ArrowsClockwise size={16} /> 링크 새로 만들기
              </Button>
            }
            title="링크를 새로 만들까요?"
            description="지금 링크는 더 이상 열리지 않아요. 링크로 참여했던 사람도 새 링크로 다시 참여해야 해요. 이미 받은 답은 그대로 남아요."
            confirmLabel="새로 만들기"
            danger
            onConfirm={() => run(() => api.apps.link.rotate(app.id), "새 링크를 만들었어요")}
          />
        </div>
      )}
    </Page>
  );
}
