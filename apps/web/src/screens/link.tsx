import { type LinkAppInfo, NICKNAME_MAX, isUserMadeHtml } from "@ourkit/schema";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, linkApi } from "../api";
import { ENGINE_UI, themeOf } from "../engines";
import { HtmlRunner } from "../engines/html/runner";
import { useAppRunLog } from "../lib/app-track";
import { errorText, isLinkBlocked, isNotFound } from "../lib/errors";
import { LiveContext, useLive } from "../lib/live";
import { useAppTheme } from "../lib/theme";
import { track } from "../lib/track";
import type { TrackContext } from "../lib/track-core";
import { Link } from "../router";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ErrorNote, Loading, Page } from "../ui/page";
import { ReportButton } from "./report";

/** 기본 템플릿 HTML 앱에서 링크 참여자가 남긴 것이 누구에게 보이는지 */
const HTML_PRIVACY = {
  group: "내가 남긴 것은 이 앱을 만든 그룹과 나만 볼 수 있어요.",
  public: "내가 남긴 것은 이 링크로 들어온 모두가 볼 수 있어요.",
} as const;

/** 직접 만든 HTML 앱 표시(설계: stage2-design 6장). Ourkit 이 만든 기본 템플릿과 구분합니다. */
function UserMadeBadge() {
  return (
    <span
      data-testid="user-made-badge"
      className="shrink-0 whitespace-nowrap rounded-full bg-ink/5 px-2 py-0.5 text-xs text-muted"
      title="Ourkit이 만든 기본 템플릿이 아니라 사용자가 직접 만든 앱이에요."
    >
      사용자가 만든 앱
    </span>
  );
}

const linkCtx = (info: LinkAppInfo | null): TrackContext =>
  info ? { template: info.templateId ?? "user" } : {};

/** 공유 링크로 들어온 비회원 화면. 로그인 없이 닉네임만(설정에 따라) 받고 참여합니다. */
export function LinkScreen(props: { token: string; standalone: boolean }) {
  const client = useMemo(() => linkApi(props.token), [props.token]);
  const [info, setInfo] = useState<LinkAppInfo | null>(null);
  const [err, setErr] = useState<unknown>(null);

  const load = useCallback(() => {
    client
      .info()
      .then((i) => {
        setInfo(i);
        setErr(null);
      })
      .catch(setErr);
  }, [client]);
  useEffect(() => load(), [load]);
  useAppTheme(themeOf(info?.config));
  // 참여한 뒤에만 실시간 연결(참여자 쿠키로 확인)
  const live = useLive(info?.me ? `/v1/l/${encodeURIComponent(props.token)}/live` : null);

  // 사용 기록: 링크를 연 것(처음 정보를 받은 때 한 번), 참여한 뒤 앱이 열린 것
  const opened = useRef<string | null>(null);
  useEffect(() => {
    if (!info || opened.current === props.token) return;
    opened.current = props.token;
    track({ name: "link_open", props: { nickname_mode: info.nicknameMode } }, linkCtx(info));
  }, [info, props.token]);
  const runLog = useAppRunLog(props.token);
  const log = info?.me
    ? runLog.start({ engine: info.engine, templateId: info.templateId, via: "link" })
    : undefined;
  useEffect(() => {
    if (info?.me && info.engine !== "html") log?.opened();
  }, [info, log]);

  if (!info) {
    if (!err) return <Loading />;
    const blocked = isLinkBlocked(err);
    return (
      <Page className="flex min-h-dvh flex-col justify-center text-center">
        <div className="text-5xl" aria-hidden>
          🔒
        </div>
        <h1 className="mt-3 text-2xl">
          {isNotFound(err) || blocked ? "이 링크는 열 수 없어요" : "잠시 문제가 생겼어요"}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          {blocked
            ? "신고가 접수되어 링크를 잠시 닫았어요. 운영자가 확인한 뒤 다시 열 수 있어요."
            : isNotFound(err)
              ? "링크가 꺼졌거나 새 링크로 바뀌었을 수 있어요. 보내 준 사람에게 다시 물어봐 주세요."
              : errorText(err)}
        </p>
        {!props.standalone && <MakeYourOwn ctx={linkCtx(info)} />}
      </Page>
    );
  }

  // 기본 템플릿 HTML 앱: 참여한 뒤에는 화면 전체를 실행 칸에 줍니다(멤버 화면과 같은 격리 iframe).
  if (info.engine === "html" && info.me) {
    return (
      <LiveContext.Provider value={live}>
        <div className="flex h-[100dvh] flex-col">
          <div className="flex items-center justify-between gap-3 px-4 py-2 text-xs text-muted">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{info.me.name}(으)로 참여 중</span>
              {isUserMadeHtml(info.engine, info.config) && <UserMadeBadge />}
            </span>
            <span className="flex shrink-0 items-center gap-3">
              <ReportButton onReport={client.report} />
              {!props.standalone && (
                <Link
                  to="/"
                  className="font-semibold underline-offset-4 hover:underline"
                  onClick={() => track({ name: "link_signup_click", props: {} }, linkCtx(info))}
                >
                  Ourkit으로 나도 만들기 →
                </Link>
              )}
            </span>
          </div>
          <HtmlRunner
            as={{ kind: "link", token: props.token }}
            title={info.title}
            showErrors={false}
            log={log}
          />
        </div>
      </LiveContext.Provider>
    );
  }

  const Runner = ENGINE_UI[info.engine]?.Runner;
  return (
    <LiveContext.Provider value={live}>
      <Page>
        {info.me === null ? (
          <JoinForm
            info={info}
            onJoin={async (nickname) => {
              await client.join({ nickname });
              track(
                { name: "link_join", props: { nickname_mode: info.nicknameMode } },
                linkCtx(info),
              );
              load();
            }}
          />
        ) : (
          <>
            <p className="py-2 text-right text-xs text-muted">{info.me.name}(으)로 참여 중</p>
            {Runner ? (
              <Runner
                title={info.title}
                config={info.config}
                data={client.data}
                viewer={{
                  kind: "participant",
                  canManage: false,
                  visibility: info.visibility,
                  level: info.level,
                }}
              />
            ) : (
              <p className="py-16 text-center text-muted">이 앱은 준비 중이에요.</p>
            )}
          </>
        )}
        {!props.standalone && <MakeYourOwn ctx={linkCtx(info)} />}
        <p className="mt-4 pb-6 text-center">
          <ReportButton onReport={client.report} />
        </p>
      </Page>
    </LiveContext.Provider>
  );
}

function JoinForm(props: {
  info: LinkAppInfo;
  onJoin: (nickname: string | undefined) => Promise<void>;
}) {
  const { info } = props;
  const theme = themeOf(info.config);
  const intro = typeof info.config.intro === "string" ? info.config.intro : "";
  const [nickname, setNickname] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const mode = info.nicknameMode;
  const privacy = info.engine === "html" ? HTML_PRIVACY : (ENGINE_UI[info.engine]?.privacy ?? null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = nickname.trim();
    if (mode === "required" && !n) {
      setErr("닉네임을 써 주세요.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await props.onJoin(mode !== "off" && n ? n : undefined);
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-[70dvh] flex-col justify-center text-center">
      <div className="text-6xl" aria-hidden>
        {theme?.emoji ?? "✨"}
      </div>
      <h1 className="mt-4 text-3xl leading-tight">{info.title}</h1>
      {isUserMadeHtml(info.engine, info.config) && (
        <p className="mt-2">
          <UserMadeBadge />
        </p>
      )}
      {intro && <p className="mt-3 whitespace-pre-line text-[15px] text-muted">{intro}</p>}
      <div className="mt-8 space-y-3 text-left">
        {mode !== "off" && (
          <Input
            aria-label="닉네임"
            value={nickname}
            maxLength={NICKNAME_MAX}
            placeholder={mode === "required" ? "닉네임" : "닉네임 (비워 두면 익명)"}
            onChange={(e) => setNickname(e.target.value)}
          />
        )}
        {err && <ErrorNote>{err}</ErrorNote>}
        <Button type="submit" size="lg" disabled={busy}>
          참여하기
        </Button>
        {privacy && <p className="text-center text-xs text-muted">{privacy[info.visibility]}</p>}
      </div>
    </form>
  );
}

/** 비회원이 "나도 만들기"로 가입하러 감(link_signup_click). 공개 공간 대표 페이지에서도 씀 */
export function MakeYourOwn(props: { ctx?: TrackContext }) {
  return (
    <p className="mt-12 text-center">
      <Link
        to="/"
        className="text-sm font-semibold text-muted underline-offset-4 hover:underline"
        onClick={() => track({ name: "link_signup_click", props: {} }, props.ctx)}
      >
        Ourkit으로 나도 만들기 →
      </Link>
    </p>
  );
}
