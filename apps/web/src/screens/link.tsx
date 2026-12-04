import { type LinkAppInfo, NICKNAME_MAX } from "@ourkit/schema";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { ENGINE_UI, themeOf } from "../engines";
import { errorText, isNotFound } from "../lib/errors";
import { useAppTheme } from "../lib/theme";
import { Link } from "../router";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ErrorNote, Loading, Page } from "../ui/page";

/** 공유 링크로 들어온 비회원 화면. 로그인 없이 닉네임만(설정에 따라) 받고 참여합니다. */
export function LinkScreen(props: { token: string; standalone: boolean }) {
  const client = useMemo(() => api.link(props.token), [props.token]);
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

  if (!info) {
    if (!err) return <Loading />;
    return (
      <Page className="flex min-h-dvh flex-col justify-center text-center">
        <div className="text-5xl" aria-hidden>
          🔒
        </div>
        <h1 className="mt-3 text-2xl">
          {isNotFound(err) ? "이 링크는 열 수 없어요" : "잠시 문제가 생겼어요"}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          {isNotFound(err)
            ? "링크가 꺼졌거나 새 링크로 바뀌었을 수 있어요. 보내 준 사람에게 다시 물어봐 주세요."
            : errorText(err)}
        </p>
        {!props.standalone && <MakeYourOwn />}
      </Page>
    );
  }

  const Runner = ENGINE_UI[info.engine]?.Runner;
  return (
    <Page>
      {info.me === null ? (
        <JoinForm info={info} onJoin={(nickname) => client.join({ nickname }).then(load)} />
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
      {!props.standalone && <MakeYourOwn />}
    </Page>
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
  const privacy = ENGINE_UI[info.engine]?.privacy ?? null;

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

function MakeYourOwn() {
  return (
    <p className="mt-12 text-center">
      <Link to="/" className="text-sm font-semibold text-muted underline-offset-4 hover:underline">
        Ourkit으로 나도 만들기 →
      </Link>
    </p>
  );
}
