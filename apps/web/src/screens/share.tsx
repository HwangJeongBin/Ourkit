import {
  type AppDetail,
  ENGINES,
  type LinkLevel,
  type LinkSettings,
  type LinkVisibility,
  type NicknameMode,
  type UpdateLinkInput,
  htmlLinkShareable,
  linkWriteNeedsNickname,
} from "@ourkit/schema";
import { ArrowsClockwise, Copy, ShareNetwork } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { themeOf } from "../engines";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { canNativeShare, copyText, shareOrCopy } from "../lib/share";
import { useAppTheme } from "../lib/theme";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Choice } from "../ui/choice";
import { Confirm } from "../ui/confirm";
import { KakaoShareButton } from "../ui/kakao-share-button";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { Switch } from "../ui/switch";
import { useToast } from "../ui/toast";

const VISIBILITY = [
  {
    value: "group",
    label: "그룹에서만 보기",
    hint: "링크로 들어온 사람은 자기가 남긴 것만 봐요. 공간 멤버는 모두 볼 수 있어요.",
  },
  {
    value: "public",
    label: "모두에게 공개",
    hint: "링크로 들어온 사람도 다른 사람이 남긴 것을 모두 봐요.",
  },
] as const satisfies readonly { value: LinkVisibility; label: string; hint: string }[];

const NICKNAME = [
  { value: "required", label: "닉네임 꼭 받기" },
  { value: "optional", label: "닉네임은 선택", hint: "안 쓰면 '익명 1'처럼 보여요." },
  { value: "off", label: "닉네임 받지 않기", hint: "모두 '익명 1'처럼 보여요." },
] as const satisfies readonly { value: NicknameMode; label: string; hint?: string }[];

const LEVEL = [
  { value: "view", label: "보기만", hint: "링크로 들어온 사람은 목록만 봐요." },
  {
    value: "check",
    label: "체크하기",
    hint: "체크하고 해제할 수 있어요. 누가 체크했는지 보이도록 닉네임을 꼭 받아요.",
  },
  {
    value: "check_add",
    label: "체크하기 + 항목 추가",
    hint: "항목도 추가하고, 자기가 추가한 항목은 고치거나 지울 수 있어요.",
  },
] as const satisfies readonly { value: LinkLevel; label: string; hint: string }[];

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
    const note = await shareOrCopy(link.url, app.title);
    if (note) toast(note);
  };
  const nativeShare = canNativeShare();
  // 멤버끼리만 쓰는 템플릿(마니또·기념일·같이 보며 하트)은 링크를 켜지 못합니다(서버도 403). 이미 켜져 있으면 끄기만 가능.
  // 직접 만든 HTML 앱은 별도 실행 주소(4-4)에서 돌아서 링크로 공개할 수 있습니다.
  const html = app.engine === "html";
  const lockedHtml = html && !htmlLinkShareable(app.config.source);
  // 신고가 쌓여 닫힌 링크는 운영자가 확인할 때까지 켤 수 없음(끄기만 가능, 서버도 403)
  const disabled = !canEdit || busy || ((lockedHtml || link.blocked) && !link.enabled);
  const level = link.level ?? "view";
  const manifest = ENGINES[app.engine];
  // 링크 참여자가 공개 범위와 상관없이 모두 보는 엔진(체크리스트)은 공개 범위를 고를 필요가 없음
  // HTML 앱은 모든 컬렉션이 공개 범위를 따릅니다(HTML_COLLECTION).
  const visibilityMatters =
    html || Object.values(manifest.collections).some((c) => c.link(level).read === "visibility");
  const nicknameForced = linkWriteNeedsNickname(app.engine, { nicknameMode: "off", level });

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

      {link.blocked && (
        <p
          data-testid="link-blocked"
          className="mb-3 rounded-md bg-red-50 px-3 py-2.5 text-sm text-red-700"
        >
          신고가 여러 번 들어와 링크를 잠시 닫았어요. 운영자가 확인한 뒤 다시 열 수 있어요. 공간
          멤버와는 지금처럼 함께 쓸 수 있어요.
        </p>
      )}
      {lockedHtml && (
        <p className="mb-3 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          {MEMBER_ONLY_WHY[String(app.config.source).replace(/^template:/, "")] ??
            MEMBER_ONLY_WHY.manitto}{" "}
          공간 멤버와는 지금처럼 함께 쓸 수 있어요.
        </p>
      )}
      {html && !lockedHtml && (
        <p className="mb-3 rounded-md bg-surface px-3 py-2.5 text-sm text-muted">
          링크로 들어온 사람은 앱 설정(⚙️)을 바꿀 수 없어요. 남긴 것이 누구에게 보일지는 아래 공개
          범위를 따라요.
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
        {link.enabled && !link.blocked && link.url && (
          <div className="mt-4">
            <p
              data-testid="share-url"
              className="break-all rounded-md bg-bg px-3 py-2.5 font-mono text-[13px]"
            >
              {link.url}
            </p>
            <KakaoShareButton url={link.url} className="mt-2" />
            {/* 공유 시트를 못 여는 브라우저(카카오톡 인앱 등)에선 공유하기를 숨기고 복사만 */}
            <div className={cn("mt-2 grid gap-2", nativeShare && "grid-cols-2")}>
              <Button variant="secondary" onClick={copy}>
                <Copy size={18} /> 복사
              </Button>
              {nativeShare && (
                <Button onClick={share}>
                  <ShareNetwork size={18} /> 공유하기
                </Button>
              )}
            </div>
          </div>
        )}
      </Card>

      {manifest.linkLevels && (
        <section className="mt-6">
          <h2 className="mb-2 font-sans text-[15px] font-semibold">
            링크로 들어온 사람이 할 수 있는 일
          </h2>
          <Choice
            name="링크 권한"
            value={level}
            options={LEVEL.filter((o) => manifest.linkLevels?.includes(o.value))}
            disabled={disabled}
            onChange={(next) => update({ level: next })}
          />
        </section>
      )}
      {visibilityMatters && (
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
      )}
      <section className="mt-6">
        <h2 className="mb-2 font-sans text-[15px] font-semibold">닉네임</h2>
        <Choice
          name="닉네임"
          value={link.nicknameMode}
          options={NICKNAME}
          disabled={disabled || nicknameForced}
          onChange={(nicknameMode) => update({ nicknameMode })}
        />
        {nicknameForced && (
          <p className="mt-2 text-xs text-muted">
            체크를 허용하면 누가 체크했는지 보여야 해서 닉네임을 꼭 받아요.
          </p>
        )}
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

/** 링크로 공유하지 않는 HTML 템플릿마다 그 까닭(HTML_MEMBER_ONLY_TEMPLATES) */
const MEMBER_ONLY_WHY: Record<string, string> = {
  manitto: "이 템플릿은 공간 멤버끼리 짝을 뽑아서 링크로 공유하지 않아요.",
  anniversary: "이 템플릿은 사진을 공간 멤버끼리만 보도록 링크로 공유하지 않아요.",
  "heart-together":
    "이 템플릿은 지금 함께 보는 공간 멤버끼리만 반응을 주고받아서 링크로 공유하지 않아요.",
  "couple-questions": "이 템플릿은 공간 멤버가 모두 답해야 답이 열려서 링크로 공유하지 않아요.",
  "role-cards": "이 템플릿은 공간 멤버에게 카드를 한 장씩 나눠 줘서 링크로 공유하지 않아요.",
  telepathy: "이 템플릿은 공간 멤버가 모두 골라야 답이 공개돼서 링크로 공유하지 않아요.",
};
