import type { InvitePreview, Me } from "@ourkit/schema";
import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { track } from "../lib/track";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { ErrorNote, Loading, Page } from "../ui/page";
import { LoginScreen } from "./login";

export function InviteScreen(props: { token: string; me: Me | null; onLogin: () => void }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: 초대 화면을 연 처음 한 번의 로그인 상태만 남깁니다.
  useEffect(() => {
    track({ name: "invite_open", props: { logged_in: props.me !== null } });
  }, [props.token]);

  useEffect(() => {
    api.invites
      .preview(props.token)
      .then(setPreview)
      .catch((e) => setErr(errorText(e)));
  }, [props.token]);

  const accept = async () => {
    try {
      const r = await api.invites.accept(props.token);
      navigate(`/s/${r.spaceId}`, { replace: true });
    } catch (e) {
      setErr(errorText(e));
    }
  };

  if (err && !preview) {
    return (
      <Page className="pt-16">
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!preview) return <Loading />;
  if (!props.me) {
    return (
      <>
        <p className="mx-auto max-w-md px-4 pt-8 text-center text-[15px]">
          <b>{preview.invitedBy}</b>님이 <b>{preview.spaceName}</b>에 초대했어요.
          <br />
          로그인하면 바로 함께할 수 있어요.
        </p>
        <LoginScreen next={`/i/${props.token}`} error={null} onLogin={props.onLogin} />
      </>
    );
  }
  return (
    <Page className="flex min-h-dvh flex-col justify-center text-center">
      <div className="text-6xl" aria-hidden>
        💌
      </div>
      <h1 className="mt-4 text-3xl">{preview.spaceName}</h1>
      <p className="mt-2 text-muted">
        {preview.invitedBy}님이 초대했어요 · {preview.memberCount}/{preview.maxMembers}명
      </p>
      {err && <ErrorNote>{err}</ErrorNote>}
      <Button size="lg" className="mt-8" onClick={accept}>
        함께하기
      </Button>
    </Page>
  );
}
