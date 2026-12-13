import {
  FEEDBACK_KIND_LABEL,
  type FeedbackReply,
  type FixedErrorReport,
  type Me,
  SPACE_KIND_LABEL,
  SPACE_NAME_MAX,
  type Space,
  type SpaceKind,
  isGroupSpace,
} from "@ourkit/schema";
import { CaretRight, ChatCircleText, CheckCircle, Plus, UserCircle } from "@phosphor-icons/react";
import { type FormEvent, useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import {
  SPACE_KIND_OPTIONS,
  SPACE_NAME_EXAMPLE,
  SpaceKindIcon,
  firstSpaceName,
} from "../lib/space-kind";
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
      <FixedReports />
      <FeedbackReplies />
      {/* 불러오는 동안 '내 공간' 제목을 먼저 띄우면 공간이 없는 사람에게 온보딩으로 바뀌며 깜빡임 */}
      {spaces === null && !err ? (
        <Loading />
      ) : spaces?.length === 0 ? (
        <Onboarding me={props.me} error={err} onError={setErr} />
      ) : (
        <Spaces spaces={spaces} groups={groups} publics={publics} err={err} onError={setErr} />
      )}
    </Page>
  );
}

/** 공간 목록(공간이 하나라도 있을 때, 또는 불러오는 중) */
function Spaces(props: {
  spaces: Space[] | null;
  groups: Space[];
  publics: Space[];
  err: string | null;
  onError: (m: string) => void;
}) {
  const { spaces, groups, publics, err } = props;
  return (
    <>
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
      <NewSpace onError={props.onError} />
    </>
  );
}

/**
 * 공간이 하나도 없는 사람(처음 가입, 공개 링크에서 '나도 만들기'로 온 사람 등)의 홈.
 * 고르면 이름을 묻지 않고 바로 공간을 만들어 그 종류의 템플릿 고르기로 갑니다.
 * 초대로 가입한 사람은 이미 공간이 있어서 보지 않습니다.
 */
function Onboarding(props: { me: Me; error: string | null; onError: (m: string) => void }) {
  const [busy, setBusy] = useState<SpaceKind | null>(null);
  const pick = async (kind: SpaceKind) => {
    if (busy) return;
    setBusy(kind);
    track({ name: "onboarding_pick", props: { kind } });
    try {
      const s = await api.spaces.create({ name: firstSpaceName(kind, props.me.displayName), kind });
      navigate(`/s/${s.id}/new`);
    } catch (e) {
      props.onError(errorText(e));
      setBusy(null);
    }
  };
  return (
    <section aria-labelledby="onboarding-title">
      <h1 id="onboarding-title" className="mt-4 text-2xl">
        누구와 쓸까요?
      </h1>
      <p className="mt-1 text-[15px] text-muted">
        고르면 바로 공간이 생기고, 어울리는 앱을 보여 드려요. 이름은 나중에 바꿀 수 있어요.
      </p>
      {props.error && <ErrorNote>{props.error}</ErrorNote>}
      <ul className="mt-4 space-y-2">
        {SPACE_KIND_OPTIONS.map((o) => (
          <li key={o.value}>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => pick(o.value)}
              className="block w-full rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60"
            >
              <Card className="flex items-center gap-3 hover:bg-bg">
                <SpaceKindIcon kind={o.value} />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{o.label}</span>
                  <span className="block text-sm text-muted">{o.hint}</span>
                </span>
                <CaretRight size={18} className="text-muted" />
              </Card>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const WHERE_LABEL: Record<FixedErrorReport["where"], string> = {
  check: "올리기 전 검사",
  preview: "미리보기",
  upload: "올리기",
  repeat: "AI로 만들기",
  ask: "AI로 만들기",
};

/**
 * 보내 주신 오류를 고쳤으면 다음 방문 때 한 번 알려 드립니다(사용 기록 설계 7장). 확인을 누르면 다시 뜨지 않아요.
 * 못 불러와도 홈은 그대로 씁니다.
 */
function FixedReports() {
  const [items, setItems] = useState<FixedErrorReport[]>([]);
  useEffect(() => {
    api.errorReports
      .fixed()
      .then((r) => setItems(r.items))
      .catch(() => {});
  }, []);
  const x = items[0];
  if (!x) return null;
  const date = new Date(x.createdAt).toLocaleDateString("ko-KR", {
    month: "long",
    day: "numeric",
  });
  const ok = () => {
    setItems((xs) => xs.slice(1));
    void api.errorReports.seen(x.id).catch(() => {});
  };
  return (
    <section aria-label="보내 주신 오류를 고쳤어요" className="mt-4">
      <Card className="space-y-2">
        <div className="flex items-start gap-2">
          <CheckCircle size={22} weight="fill" className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">보내 주신 오류를 고쳤어요</p>
            <p className="mt-0.5 text-sm text-muted">
              {date}에 {WHERE_LABEL[x.where]}에서 보내 주신 오류예요. 다시 해 보시겠어요?
            </p>
            {x.note && <p className="mt-1 text-sm">{x.note}</p>}
          </div>
        </div>
        <Button size="sm" variant="secondary" className="w-full" onClick={ok}>
          확인
          {items.length > 1 && <span className="text-muted">({items.length - 1}개 더)</span>}
        </Button>
      </Card>
    </section>
  );
}

/** 보내 주신 의견에 운영자가 답하면 다음 방문 때 한 번 보여 드립니다(4+1). 못 불러와도 홈은 그대로. */
function FeedbackReplies() {
  const [items, setItems] = useState<FeedbackReply[]>([]);
  useEffect(() => {
    api.feedback
      .replies()
      .then((r) => setItems(r.items))
      .catch(() => {});
  }, []);
  const x = items[0];
  if (!x) return null;
  const ok = () => {
    setItems((xs) => xs.slice(1));
    void api.feedback.seen(x.id).catch(() => {});
  };
  return (
    <section aria-label="보내 주신 의견에 답이 왔어요" className="mt-4">
      <Card className="space-y-2">
        <div className="flex items-start gap-2">
          <ChatCircleText size={22} weight="fill" className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">보내 주신 의견에 답이 왔어요</p>
            <p className="mt-0.5 text-sm text-muted">
              {FEEDBACK_KIND_LABEL[x.kind]} · “{x.text}”
            </p>
            <p className="mt-1 whitespace-pre-wrap text-[15px]">{x.reply}</p>
          </div>
        </div>
        <Button size="sm" variant="secondary" className="w-full" onClick={ok}>
          확인
          {items.length > 1 && <span className="text-muted">({items.length - 1}개 더)</span>}
        </Button>
      </Card>
    </section>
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
