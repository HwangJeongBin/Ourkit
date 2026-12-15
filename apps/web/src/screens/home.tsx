import {
  FEEDBACK_KIND_LABEL,
  type FeedbackReply,
  type FixedErrorReport,
  type Me,
  type Space,
  type SpaceKind,
  type StoreResult,
  storeTemplateId,
} from "@ourkit/schema";
import { CaretRight, ChatCircleText, CheckCircle, Storefront } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { SPACE_KIND_OPTIONS, SpaceKindIcon, firstSpaceName } from "../lib/space-kind";
import { track } from "../lib/track";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { ErrorNote, Loading, Page } from "../ui/page";
import { TabBar } from "../ui/tab-bar";
import { HomeSpaces } from "./home-spaces";

export function HomeScreen(props: { me: Me }) {
  const [spaces, setSpaces] = useState<Space[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.spaces
      .list()
      .then((r) => setSpaces(r.spaces))
      .catch((e) => setErr(errorText(e)));
  }, []);

  return (
    <Page wide nav>
      {/* 노트북에서는 왼쪽 메뉴 위에 Ourkit 이 있어 숨김 */}
      <header className="flex h-14 items-center lg:hidden">
        <span className="font-display text-2xl">Ourkit</span>
      </header>
      <FixedReports />
      <FeedbackReplies />
      <StoreResults />
      {/* 불러오는 동안 '내 공간' 제목을 먼저 띄우면 공간이 없는 사람에게 온보딩으로 바뀌며 깜빡임 */}
      {spaces === null && !err ? (
        <Loading />
      ) : spaces?.length === 0 ? (
        <Onboarding me={props.me} error={err} onError={setErr} />
      ) : (
        <HomeSpaces displayName={props.me.displayName} spaces={spaces} error={err} />
      )}
      <TabBar current="home" />
    </Page>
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

const STORE_RESULT_TITLE: Record<StoreResult["outcome"], string> = {
  approved: "스토어에 올라갔어요",
  rejected: "스토어 검수에서 돌아왔어요",
  removed: "스토어에서 내려갔어요",
};

/** 스토어에 올린 앱의 검수 결과를 한 번 보여 드립니다(스토어 2단계). 못 불러와도 홈은 그대로. */
function StoreResults() {
  const [items, setItems] = useState<StoreResult[]>([]);
  useEffect(() => {
    api.store
      .results()
      .then((r) => setItems(r.items))
      .catch(() => {});
  }, []);
  const x = items[0];
  if (!x) return null;
  const done = () => {
    setItems((xs) => xs.slice(1));
    void api.store.seen(x.id).catch(() => {});
  };
  const go = (to: string) => {
    done();
    navigate(to);
  };
  return (
    <section aria-label={STORE_RESULT_TITLE[x.outcome]} className="mt-4">
      <Card className="space-y-2">
        <div className="flex items-start gap-2">
          <Storefront size={22} weight="fill" className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{STORE_RESULT_TITLE[x.outcome]}</p>
            <p className="mt-0.5 text-sm text-muted">
              {x.emoji} {x.name}
            </p>
            {x.outcome === "approved" ? (
              <p className="mt-1 text-[15px]">이제 누구나 스토어에서 보고 가져갈 수 있어요.</p>
            ) : (
              x.reason && <p className="mt-1 whitespace-pre-wrap text-[15px]">{x.reason}</p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" className="flex-1" onClick={done}>
            확인
            {items.length > 1 && <span className="text-muted">({items.length - 1}개 더)</span>}
          </Button>
          <Button
            size="sm"
            className="flex-1"
            onClick={() =>
              go(x.outcome === "approved" ? `/store/${storeTemplateId(x.id)}` : "/me/store")
            }
          >
            {x.outcome === "approved" ? "스토어에서 보기" : "자세히 보기"}
          </Button>
        </div>
      </Card>
    </section>
  );
}
