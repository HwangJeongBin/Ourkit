import {
  type Me,
  SPACE_KIND_LABEL,
  SPACE_NAME_MAX,
  type Space,
  type SpaceKind,
  isGroupSpace,
} from "@ourkit/schema";
import { CaretRight, Plus, UserCircle } from "@phosphor-icons/react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { SPACE_KIND_OPTIONS, SPACE_NAME_EXAMPLE, SpaceKindIcon } from "../lib/space-kind";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Choice } from "../ui/choice";
import { Input } from "../ui/input";
import { ErrorNote, Loading, Page } from "../ui/page";

export function HomeScreen(props: { me: Me }) {
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.spaces
      .list()
      .then((r) => setSpaces(r.spaces))
      .catch((e) => setErr(errorText(e)));
  }, []);

  const groups = spaces?.filter((s) => isGroupSpace(s.kind)) ?? [];
  const publics = spaces?.filter((s) => !isGroupSpace(s.kind)) ?? [];

  return (
    <Page>
      <header className="flex h-14 items-center">
        <span className="font-display text-2xl">Ourkit</span>
        <span className="flex-1" />
        <Link
          to="/me"
          aria-label="내 정보"
          className="inline-flex h-10 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-ink/5"
        >
          {props.me.displayName}
          <UserCircle size={22} />
        </Link>
      </header>
      <h1 className="mt-4 text-2xl">내 공간</h1>
      {err && <ErrorNote>{err}</ErrorNote>}
      {spaces === null ? (
        !err && <Loading />
      ) : (
        <>
          <section aria-labelledby="group-spaces" className="mt-4">
            <h2 id="group-spaces" className="text-sm font-semibold text-muted">
              함께 쓰는 공간
            </h2>
            <SpaceList spaces={groups} />
          </section>
          <section aria-labelledby="public-spaces" className="mt-6">
            <h2 id="public-spaces" className="text-sm font-semibold text-muted">
              공개 공간
            </h2>
            {publics.length === 0 ? (
              <p className="mt-1 text-sm text-muted">
                링크 하나로 누구나 참여하는 앱을 모아 두는 곳이에요.
              </p>
            ) : (
              <SpaceList spaces={publics} />
            )}
          </section>
        </>
      )}
      <NewSpace onError={setErr} />
    </Page>
  );
}

function SpaceList(props: { spaces: Space[] }) {
  return (
    <ul className="mt-2 space-y-2">
      {props.spaces.map((s) => (
        <li key={s.id}>
          <Link to={`/s/${s.id}`} className="block">
            <Card className="flex items-center gap-3 hover:bg-bg">
              <SpaceKindIcon kind={s.kind} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{s.name}</span>
                <span className="text-sm text-muted">
                  {SPACE_KIND_LABEL[s.kind]} ·{" "}
                  {isGroupSpace(s.kind)
                    ? `${s.memberCount}명 · ${s.myRole === "owner" ? "소유자" : "멤버"}`
                    : "링크로 누구나"}
                </span>
              </span>
              <CaretRight size={18} className="text-muted" />
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** 새 공간: "누구와 쓰나요?"를 먼저 고르고 이름을 적습니다. */
function NewSpace(props: { onError: (m: string) => void }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<SpaceKind | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) {
    return (
      <Button
        variant="secondary"
        className="mt-6 w-full"
        onClick={() => {
          track({ name: "space_create_start", props: {} });
          setOpen(true);
        }}
      >
        <Plus size={18} weight="bold" /> 새 공간 만들기
      </Button>
    );
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!kind || !name.trim() || busy) return;
    setBusy(true);
    try {
      const s = await api.spaces.create({ name, kind });
      navigate(`/s/${s.id}`);
    } catch (e) {
      props.onError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Card className="mt-6">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 className="mb-2 text-lg">누구와 쓰나요?</h2>
          <Choice name="공간 종류" value={kind} options={SPACE_KIND_OPTIONS} onChange={setKind} />
        </div>
        <Input
          aria-label="새 공간 이름"
          value={name}
          maxLength={SPACE_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          placeholder={`새 공간 이름 (예: ${SPACE_NAME_EXAMPLE[kind ?? "friends"]})`}
        />
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
            취소
          </Button>
          <Button type="submit" disabled={!kind || !name.trim() || busy}>
            만들기
          </Button>
        </div>
      </form>
    </Card>
  );
}
