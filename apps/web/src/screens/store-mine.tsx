import {
  type MyStoreItem,
  STORE_DESC_MAX,
  STORE_NAME_MAX,
  STORE_NICK_MAX,
  type StoreCandidate,
  type StoreCandidateList,
  TEMPLATE_CATEGORY_LABEL,
  TemplateCategory,
  storeTemplateId,
} from "@ourkit/schema";
import { CaretRight, Plus, Storefront } from "@phosphor-icons/react";
import { type FormEvent, type ReactNode, useEffect, useId, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Choice } from "../ui/choice";
import { Confirm } from "../ui/confirm";
import { Input, Label } from "../ui/input";
import { BottomBar, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";
import { CATEGORY_ABOUT } from "./store-parts";

/**
 * 스토어 2단계: 내 정보 > 스토어에 올린 앱(/me/store)과 신청 화면(/me/store/new?app=).
 * 신청 입구는 공간 앱 '⋯' 메뉴의 '스토어에 올리기'와 스토어의 '내 앱 올리기' 두 곳이고 같은 화면으로 옵니다.
 * 운영자가 승인해야 스토어에 보여요(결정 2026-12-14).
 */
export const myStoreUrl = "/me/store";
export function storeSubmitUrl(appId?: string) {
  return appId ? `/me/store/new?app=${encodeURIComponent(appId)}` : "/me/store/new";
}

/** 지금 상태 한 줄 */
function statusText(it: Pick<MyStoreItem, "status" | "pending">): { text: string; tone: Tone } {
  if (it.status === "pending") return { text: "검수 중", tone: "wait" };
  if (it.status === "approved")
    return it.pending
      ? { text: "게시 중 · 새 버전 검수 중", tone: "ok" }
      : { text: "게시 중", tone: "ok" };
  if (it.status === "hidden") return { text: "신고가 들어와 잠시 숨김", tone: "bad" };
  if (it.status === "rejected")
    return it.pending ? { text: "다시 검수 중", tone: "wait" } : { text: "반려", tone: "bad" };
  return { text: "내림", tone: "muted" };
}

type Tone = "ok" | "wait" | "bad" | "muted";
function StatusPill(props: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={cn(
        "inline-block rounded-full px-2 py-0.5 text-[12px] font-semibold",
        props.tone === "ok" && "bg-[#E3F4E6] text-[#2F6B3A]",
        props.tone === "wait" && "bg-[#FFF3C4] text-[#7A5B00]",
        props.tone === "bad" && "bg-[#FFE3E0] text-[#A1271B]",
        props.tone === "muted" && "bg-ink/[0.06] text-muted",
      )}
    >
      {props.children}
    </span>
  );
}

export function MyStoreScreen() {
  const toast = useToast();
  const [items, setItems] = useState<MyStoreItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () =>
    api.store
      .mine()
      .then((r) => setItems(r.items))
      .catch((e) => setErr(errorText(e)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: 처음 한 번
  useEffect(() => {
    void load();
  }, []);

  const takeDown = async (it: MyStoreItem) => {
    try {
      await api.store.remove(it.id);
      toast("스토어에서 내렸어요");
      void load();
    } catch (e) {
      toast(errorText(e));
    }
  };

  return (
    <Page nav>
      <TopBar back="/me" title="스토어에 올린 앱" />
      <p className="text-[15px] text-muted">
        직접 만든 앱을 스토어에 올리면 다른 사람도 자기 공간에 가져가 쓸 수 있어요. 운영자가 확인한
        뒤에 보여요.
      </p>
      <Button className="mt-4 w-full" onClick={() => navigate(storeSubmitUrl())}>
        <Plus size={18} weight="bold" /> 내 앱 올리기
      </Button>
      {err && (
        <div className="mt-4">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      {items === null && !err && <Loading />}
      {items?.length === 0 && (
        <p className="mt-10 text-center text-muted">아직 올린 앱이 없어요.</p>
      )}
      <ul className="mt-5 space-y-3 pb-8">
        {items?.map((it) => {
          const s = statusText(it);
          const gone = it.status === "removed";
          return (
            <li key={it.id}>
              <Card>
                <div className="flex items-start gap-3">
                  <span aria-hidden className="text-4xl">
                    {it.emoji}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{it.name}</p>
                    <p className="mt-0.5 text-[13px] text-muted">
                      {TEMPLATE_CATEGORY_LABEL[it.category]} · {it.nick} 님이 만든 앱
                      {it.status === "approved" && it.uses > 0 && ` · ${it.uses}곳에서 써요`}
                    </p>
                    <p className="mt-1.5">
                      <StatusPill tone={s.tone}>{s.text}</StatusPill>
                    </p>
                  </div>
                </div>
                {it.rejectReason && !it.pending && it.status !== "approved" && (
                  <p className="mt-3 rounded-md bg-bg px-3 py-2 text-[13px]">
                    <span className="font-semibold">운영자 메모</span> · {it.rejectReason}
                  </p>
                )}
                {it.rejectReason && it.status === "approved" && !it.pending && (
                  <p className="mt-3 rounded-md bg-bg px-3 py-2 text-[13px]">
                    <span className="font-semibold">새 버전 반려</span> · {it.rejectReason}
                  </p>
                )}
                {it.status === "hidden" && (
                  <p className="mt-3 text-[13px] text-muted">
                    운영자가 확인하고 문제가 없으면 다시 보여요.
                  </p>
                )}
                {!gone && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {it.status === "approved" && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(`/store/${storeTemplateId(it.id)}`)}
                      >
                        스토어에서 보기
                      </Button>
                    )}
                    {it.appId && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => navigate(storeSubmitUrl(it.appId ?? undefined))}
                      >
                        {it.status === "approved" || it.status === "hidden"
                          ? "새 버전 올리기"
                          : "고쳐서 다시 신청"}
                      </Button>
                    )}
                    <Confirm
                      trigger={
                        <Button size="sm" variant="ghost" className="text-red-600">
                          {it.status === "approved" || it.status === "hidden"
                            ? "스토어에서 내리기"
                            : "신청 취소"}
                        </Button>
                      }
                      title="스토어에서 내릴까요?"
                      description="스토어에서 바로 빠져요. 이미 가져간 공간의 앱은 그대로 남아요. 다시 올리려면 처음부터 신청해요."
                      confirmLabel="내리기"
                      danger
                      onConfirm={() => void takeDown(it)}
                    />
                  </div>
                )}
              </Card>
            </li>
          );
        })}
      </ul>
    </Page>
  );
}

/** 이모지 고르기 칸 아래 빠른 선택 */
const EMOJI_PICKS = ["✨", "💌", "🎲", "🍀", "🎯", "📸", "🗓️", "🍽️", "🎁", "🧩", "💬", "⭐️"];
const CATEGORY_OPTIONS = TemplateCategory.options.map((value) => ({
  value,
  label: TEMPLATE_CATEGORY_LABEL[value],
  hint: CATEGORY_ABOUT[value],
}));

export function StoreSubmitScreen(props: { appId: string | null }) {
  const [list, setList] = useState<StoreCandidateList | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.store
      .candidates()
      .then(setList)
      .catch((e) => setErr(errorText(e)));
  }, []);

  const back = myStoreUrl;
  if (err) {
    return (
      <Page>
        <TopBar back={back} title="스토어에 올리기" />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!list) return <Loading />;

  const chosen = props.appId ? list.items.find((c) => c.appId === props.appId) : null;
  if (props.appId && !chosen) {
    return (
      <Page>
        <TopBar back={back} title="스토어에 올리기" />
        <ErrorNote>
          이 앱은 스토어에 올릴 수 없어요. 내가 직접 만든 앱(AI로 만들기·HTML 올리기)만 올릴 수
          있어요.
        </ErrorNote>
      </Page>
    );
  }
  if (chosen) {
    return <SubmitForm key={chosen.appId} candidate={chosen} defaultNick={list.defaultNick} />;
  }
  return <PickApp items={list.items} />;
}

/** 스토어의 '내 앱 올리기': 올릴 수 있는 내 앱 목록 */
function PickApp(props: { items: StoreCandidate[] }) {
  return (
    <Page>
      <TopBar back={myStoreUrl} title="스토어에 올리기" />
      <h1 className="text-[22px] leading-tight">어떤 앱을 올릴까요?</h1>
      <p className="mt-1 text-[15px] text-muted">
        내가 직접 만든 앱만 올릴 수 있어요. 공간에서 써 본 그대로 올라가요.
      </p>
      {props.items.length === 0 ? (
        <Card className="mt-5 text-center">
          <p className="text-4xl" aria-hidden>
            🛠️
          </p>
          <p className="mt-2 font-semibold">아직 올릴 수 있는 앱이 없어요</p>
          <p className="mt-1 text-sm text-muted">
            공간의 '새 앱 만들기'에서 AI로 앱을 만들거나 HTML 파일을 올리면 여기에 보여요.
          </p>
        </Card>
      ) : (
        <ul className="mt-5 space-y-2">
          {props.items.map((c) => (
            <li key={c.appId}>
              <Link
                to={storeSubmitUrl(c.appId)}
                className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3 transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
              >
                <span
                  aria-hidden
                  className="flex size-11 items-center justify-center rounded-[14px] bg-[#F3EBE1] text-2xl"
                >
                  {c.item?.emoji ?? c.theme?.emoji ?? "✨"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{c.title}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {c.spaceName}
                    {c.item && ` · ${statusText(c.item).text}`}
                  </span>
                </span>
                <CaretRight size={18} className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function SubmitForm(props: { candidate: StoreCandidate; defaultNick: string }) {
  const c = props.candidate;
  const prev = c.item;
  const toast = useToast();
  const ids = { name: useId(), desc: useId(), emoji: useId(), nick: useId(), agree: useId() };
  const [name, setName] = useState(prev?.name ?? c.title.slice(0, STORE_NAME_MAX));
  const [description, setDescription] = useState(prev?.description ?? "");
  const [emoji, setEmoji] = useState(prev?.emoji ?? c.theme?.emoji ?? "✨");
  const [category, setCategory] = useState<TemplateCategory | null>(prev?.category ?? null);
  const [nick, setNick] = useState(prev?.nick ?? props.defaultNick.slice(0, STORE_NICK_MAX));
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const newVersion = prev?.status === "approved" || prev?.status === "hidden";
  const ready =
    name.trim() && description.trim() && emoji.trim() && category && nick.trim() && agree;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || !category) {
      setErr(
        !category
          ? "어울리는 분류를 골라 주세요."
          : !agree
            ? "아래 확인에 체크해 주세요."
            : "빈 칸을 채워 주세요.",
      );
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      await api.store.submit(c.appId, {
        name: name.trim(),
        description: description.trim(),
        emoji: emoji.trim(),
        category,
        nick: nick.trim(),
        agree: true,
      });
      toast(
        newVersion
          ? "새 버전을 보냈어요. 확인되면 바뀌어요."
          : "보냈어요. 운영자가 확인하면 알려 드릴게요.",
      );
      navigate(myStoreUrl, { replace: true });
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page>
      <TopBar back={myStoreUrl} title={newVersion ? "새 버전 올리기" : "스토어에 올리기"} />
      <form onSubmit={submit} className="pb-28">
        <Card className="flex items-center gap-3">
          <Storefront size={28} className="shrink-0 text-accent" aria-hidden />
          <p className="text-[14px] text-muted">
            ‘{c.title}’({c.spaceName})의 지금 코드를 그대로 올려요. 공간에 남긴 기록은 같이 가지
            않아요.
          </p>
        </Card>
        {prev?.pending && (
          <p className="mt-3 rounded-md bg-[#FFF3C4] px-3 py-2 text-sm">
            검수 중인 신청이 있어요. 다시 보내면 그 신청을 이 내용으로 바꿔요.
          </p>
        )}
        {newVersion && !prev?.pending && (
          <p className="mt-3 rounded-md bg-bg px-3 py-2 text-sm">
            확인될 때까지 스토어에는 지금 버전이 그대로 보여요.
          </p>
        )}

        <div className="mt-5 space-y-4">
          <div>
            <Label htmlFor={ids.name}>스토어에 보일 이름</Label>
            <Input
              id={ids.name}
              value={name}
              maxLength={STORE_NAME_MAX}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor={ids.desc}>한 줄 소개</Label>
            <Input
              id={ids.desc}
              value={description}
              maxLength={STORE_DESC_MAX}
              placeholder="예: 둘이 번갈아 고르는 밸런스 게임"
              onChange={(e) => setDescription(e.target.value)}
            />
            <p className="mt-1 text-right text-xs text-muted">
              {description.length}/{STORE_DESC_MAX}
            </p>
          </div>
          <div>
            <Label htmlFor={ids.emoji}>아이콘 이모지</Label>
            <div className="flex items-center gap-2">
              <Input
                id={ids.emoji}
                value={emoji}
                maxLength={16}
                className="w-20 text-center text-2xl"
                onChange={(e) => setEmoji(e.target.value)}
              />
              <ul aria-label="이모지 빠른 선택" className="flex flex-1 flex-wrap gap-1">
                {EMOJI_PICKS.map((x) => (
                  <li key={x}>
                    <button
                      type="button"
                      aria-label={x}
                      aria-pressed={emoji === x}
                      onClick={() => setEmoji(x)}
                      className={cn(
                        "size-9 rounded-md text-xl transition hover:bg-ink/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                        emoji === x && "bg-accent/10",
                      )}
                    >
                      {x}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-semibold">어울리는 공간</p>
            <Choice
              name="분류"
              value={category}
              options={CATEGORY_OPTIONS}
              onChange={setCategory}
              disabled={busy}
            />
          </div>
          <div>
            <Label htmlFor={ids.nick}>만든 사람 별명</Label>
            <Input
              id={ids.nick}
              value={nick}
              maxLength={STORE_NICK_MAX}
              onChange={(e) => setNick(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted">
              스토어에 ‘{nick.trim() || "별명"} 님이 만든 앱’으로 보여요. 실명은 쓰지 않아도 돼요.
            </p>
          </div>
        </div>

        <Card className="mt-5 space-y-1.5 text-[14px] text-muted">
          <p>· 누구나 이 앱의 코드 사본을 가져가 자기 공간에서 쓸 수 있어요.</p>
          {c.hasSecrets && (
            <p>· 숨겨 둔 정답 같은 비밀 값은 사본에 들어가지 않아요. 가져간 사람이 직접 정해요.</p>
          )}
          <p>· 고친 뒤에는 ‘새 버전 올리기’로 다시 확인받아요.</p>
          <p>· 언제든 내릴 수 있고, 탈퇴하면 자동으로 내려가요.</p>
        </Card>

        <label
          htmlFor={ids.agree}
          className="mt-4 flex cursor-pointer items-start gap-3 rounded-md border border-line bg-surface p-3"
        >
          <input
            id={ids.agree}
            type="checkbox"
            checked={agree}
            onChange={(e) => setAgree(e.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-accent"
          />
          <span className="text-[15px]">
            내가 직접 만든 앱이고, 다른 사람의 이름·사진·연락처가 들어 있지 않아요.
          </span>
        </label>

        {err && (
          <div className="mt-4">
            <ErrorNote>{err}</ErrorNote>
          </div>
        )}
        <BottomBar>
          <Button size="lg" type="submit" disabled={busy || !ready}>
            {newVersion ? "새 버전 보내기" : "검수 받기"}
          </Button>
        </BottomBar>
      </form>
    </Page>
  );
}
