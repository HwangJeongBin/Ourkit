/**
 * 1단계 확인용 최소 화면입니다. 스타일은 UI 레퍼런스를 고른 뒤 입힙니다.
 */
import { OurkitApiError } from "@ourkit/client";
import type { InvitePreview, Me, Space, SpaceMember } from "@ourkit/schema";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { DEV_LOGIN, api } from "./api";
import { shouldTryAutoLogin } from "./lib/auto-login";
import { matchRoute, navigate, usePath } from "./router";

function errorText(e: unknown) {
  return e instanceof OurkitApiError ? `${e.message} (${e.code})` : String(e);
}

function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const reload = useCallback(() => {
    api.me
      .get()
      .then(setMe)
      .catch(() => setMe(null));
  }, []);
  useEffect(reload, []);
  return { me, reload };
}

export function App() {
  const path = usePath();
  const route = matchRoute(path);
  const { me, reload } = useMe();

  if (me === undefined) return <p>불러오는 중…</p>;

  const logout = async () => {
    await api.auth.logout();
    reload();
    navigate("/");
  };

  return (
    <main>
      <header>
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            navigate("/");
          }}
        >
          Ourkit
        </a>
        {me && (
          <span>
            {" "}
            · {me.displayName}{" "}
            <button type="button" onClick={logout}>
              로그아웃
            </button>
          </span>
        )}
      </header>
      {route.name === "login" && <Login next={route.next} error={route.error} onLogin={reload} />}
      {route.name === "invite" && <Invite token={route.token} me={me} />}
      {route.name === "space" && me && <SpaceDetail spaceId={route.spaceId} me={me} />}
      {route.name === "space" && !me && <Login next={path} error={null} onLogin={reload} />}
      {route.name === "home" && (me ? <Home /> : <Login next="/" error={null} onLogin={reload} />)}
      {route.name === "notFound" && <p>페이지를 찾을 수 없습니다.</p>}
    </main>
  );
}

function Login(props: { next: string; error: string | null; onLogin: () => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);

  // 카카오톡 인앱 브라우저면 자동 로그인을 한 번 시도합니다.
  useEffect(() => {
    if (shouldTryAutoLogin(navigator.userAgent, window.location.search)) {
      window.location.href = api.auth.kakaoStartUrl({ next: props.next, auto: true });
    }
  }, [props.next]);

  const devLogin = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.auth.devLogin({ name, mode: "cookie" });
      props.onLogin();
      navigate(props.next);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <section>
      <h1>로그인</h1>
      {props.error === "auto_login_failed" && (
        <p>카카오 계정으로 처음 시작하려면 동의가 필요해요.</p>
      )}
      {props.error && props.error !== "auto_login_failed" && (
        <p>로그인하지 못했어요. ({props.error})</p>
      )}
      <p>
        <a href={api.auth.kakaoStartUrl({ next: props.next })}>카카오로 시작하기</a>
      </p>
      {DEV_LOGIN && (
        <form onSubmit={devLogin}>
          <p>개발용 로그인 (같은 이름이면 같은 사용자)</p>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" />
          <button type="submit">로그인</button>
          {err && <p>{err}</p>}
        </form>
      )}
    </section>
  );
}

function Home() {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => {
    api.spaces
      .list()
      .then((r) => setSpaces(r.spaces))
      .catch((e) => setErr(errorText(e)));
  }, []);
  useEffect(load, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.spaces.create({ name });
      setName("");
      load();
    } catch (e) {
      setErr(errorText(e));
    }
  };

  return (
    <section>
      <h1>내 공간</h1>
      <ul>
        {spaces.map((s) => (
          <li key={s.id}>
            <a
              href={`/s/${s.id}`}
              onClick={(e) => {
                e.preventDefault();
                navigate(`/s/${s.id}`);
              }}
            >
              {s.name}
            </a>{" "}
            ({s.memberCount}명, {s.myRole === "owner" ? "소유자" : "멤버"})
          </li>
        ))}
      </ul>
      <form onSubmit={create}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="새 공간 이름" />
        <button type="submit">만들기</button>
      </form>
      {err && <p>{err}</p>}
    </section>
  );
}

function SpaceDetail(props: { spaceId: string; me: Me }) {
  const [space, setSpace] = useState<Space | null>(null);
  const [members, setMembers] = useState<SpaceMember[]>([]);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api.spaces.get(props.spaceId), api.spaces.members(props.spaceId)])
      .then(([s, m]) => {
        setSpace(s);
        setMembers(m.members);
      })
      .catch((e) => setErr(errorText(e)));
  }, [props.spaceId]);
  useEffect(() => load(), [load]);

  const invite = async () => {
    try {
      setInviteUrl((await api.spaces.createInvite(props.spaceId)).url);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const leave = async () => {
    try {
      await api.spaces.leave(props.spaceId);
      navigate("/");
    } catch (e) {
      setErr(errorText(e));
    }
  };

  if (err) return <p>{err}</p>;
  if (!space) return <p>불러오는 중…</p>;
  return (
    <section>
      <h1>{space.name}</h1>
      <p>{space.memberCount}명</p>
      <ul>
        {members.map((m) => (
          <li key={m.userId}>
            {m.displayName}
            {m.role === "owner" ? " (소유자)" : ""}
            {m.userId === props.me.id ? " · 나" : ""}
          </li>
        ))}
      </ul>
      <button type="button" onClick={invite}>
        초대 링크 만들기
      </button>
      {inviteUrl && (
        <p>
          <input readOnly value={inviteUrl} size={60} /> (7일 동안 유효)
        </p>
      )}
      <p>
        <button type="button" onClick={leave}>
          공간 나가기
        </button>
      </p>
    </section>
  );
}

function Invite(props: { token: string; me: Me | null }) {
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api.invites
      .preview(props.token)
      .then(setPreview)
      .catch((e) => setErr(errorText(e)));
  }, [props.token]);

  const accept = async () => {
    try {
      const r = await api.invites.accept(props.token);
      navigate(`/s/${r.spaceId}`);
    } catch (e) {
      setErr(errorText(e));
    }
  };

  if (err) return <p>{err}</p>;
  if (!preview) return <p>불러오는 중…</p>;
  return (
    <section>
      <h1>{preview.spaceName}</h1>
      <p>
        {preview.invitedBy}님이 초대했어요 · {preview.memberCount}/{preview.maxMembers}명
      </p>
      {props.me ? (
        <button type="button" onClick={accept}>
          참여하기
        </button>
      ) : (
        <Login next={`/i/${props.token}`} error={null} onLogin={() => window.location.reload()} />
      )}
    </section>
  );
}
