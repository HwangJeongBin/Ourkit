import { type Me, SPACE_NAME_MAX, type Space } from "@ourkit/schema";
import { CaretRight, UserCircle, UsersThree } from "@phosphor-icons/react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { Link } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input } from "../ui/input";
import { ErrorNote, Loading, Page } from "../ui/page";

export function HomeScreen(props: { me: Me }) {
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    api.spaces
      .list()
      .then((r) => setSpaces(r.spaces))
      .catch((e) => setErr(errorText(e)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번만
  useEffect(() => {
    void load();
  }, []);

  const create = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      await api.spaces.create({ name });
      setName("");
      await load();
    } catch (e) {
      setErr(errorText(e));
    }
  };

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
        <Loading />
      ) : (
        <ul className="mt-3 space-y-2">
          {spaces.map((s) => (
            <li key={s.id}>
              <Link to={`/s/${s.id}`} className="block">
                <Card className="flex items-center gap-3 hover:bg-bg">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/15 text-accent">
                    <UsersThree size={22} weight="fill" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{s.name}</span>
                    <span className="text-sm text-muted">
                      {s.memberCount}명 · {s.myRole === "owner" ? "소유자" : "멤버"}
                    </span>
                  </span>
                  <CaretRight size={18} className="text-muted" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={create} className="mt-6 flex gap-2">
        <Input
          aria-label="새 공간 이름"
          value={name}
          maxLength={SPACE_NAME_MAX}
          onChange={(e) => setName(e.target.value)}
          placeholder="새 공간 이름 (예: 우리 둘, 동아리)"
        />
        <Button type="submit" variant="secondary">
          만들기
        </Button>
      </form>
    </Page>
  );
}
