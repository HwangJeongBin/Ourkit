import {
  ADMIN_STORE_FILTER_LABEL,
  type AdminStoreDetail,
  AdminStoreFilter,
  type AdminStoreItem,
  REPORT_REASON_LABEL,
  type ReportReason,
  STORE_REJECT_MAX,
  TEMPLATE_CATEGORY_LABEL,
  storeTemplateId,
} from "@ourkit/schema";
import { CaretRight } from "@phosphor-icons/react";
import { type ReactNode, useCallback, useEffect, useId, useState } from "react";
import { api } from "../api";
import { HtmlPreview } from "../engines/html/preview";
import { cn } from "../lib/cn";
import { errorText, isNotFound } from "../lib/errors";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Label, Textarea } from "../ui/input";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

/**
 * 운영자 스토어 검수함(스토어 2단계). 서버가 ADMIN_USER_IDS 로 가려서, 운영자가 아니면 모두 404 → '찾을 수 없어요'.
 * 목록(검수 대기·신고로 숨김·게시 중·반려·내림) → 항목 하나(직접 써 보기, 승인·반려·숨김·복구·내리기·썸네일 다시 찍기).
 */
export function adminStoreUrl(filter: AdminStoreFilter = "review") {
  return filter === "review" ? "/admin/store" : `/admin/store?filter=${filter}`;
}

function NotFound() {
  return (
    <Page className="pt-24 text-center text-muted">
      <p>페이지를 찾을 수 없어요.</p>
    </Page>
  );
}

const STATUS_TEXT: Record<AdminStoreItem["status"], string> = {
  pending: "첫 검수",
  approved: "게시 중",
  rejected: "반려",
  hidden: "신고로 숨김",
  removed: "내림",
};

function StatusPills(props: { item: AdminStoreItem }) {
  const it = props.item;
  return (
    <span className="flex flex-wrap gap-1">
      <Pill tone={it.status === "approved" ? "ok" : it.status === "pending" ? "wait" : "muted"}>
        {STATUS_TEXT[it.status]}
      </Pill>
      {it.pending && it.status !== "pending" && <Pill tone="wait">새 버전 검수</Pill>}
      {it.reports > 0 && <Pill tone="bad">신고 {it.reports}</Pill>}
    </span>
  );
}

function Pill(props: { tone: "ok" | "wait" | "bad" | "muted"; children: ReactNode }) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[12px] font-semibold",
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

export function AdminStoreScreen(props: { filter: AdminStoreFilter }) {
  const [items, setItems] = useState<AdminStoreItem[] | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    setItems(null);
    setErr(null);
    api.admin
      .list(props.filter)
      .then((r) => setItems(r.items))
      .catch(setErr);
  }, [props.filter]);

  if (isNotFound(err)) return <NotFound />;
  return (
    <Page>
      <TopBar back="/me" title="스토어 검수함" />
      <ul aria-label="보기" className="flex flex-wrap gap-1.5">
        {AdminStoreFilter.options.map((f) => {
          const on = f === props.filter;
          return (
            <li key={f}>
              <button
                type="button"
                aria-pressed={on}
                onClick={() => navigate(adminStoreUrl(f), { replace: true })}
                className={cn(
                  "h-9 rounded-full border px-3 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                  on ? "border-ink bg-ink text-white" : "border-line bg-surface hover:bg-bg",
                )}
              >
                {ADMIN_STORE_FILTER_LABEL[f]}
              </button>
            </li>
          );
        })}
      </ul>
      {err !== null && (
        <div className="mt-4">
          <ErrorNote>{errorText(err)}</ErrorNote>
        </div>
      )}
      {items === null && err === null && <Loading />}
      {items?.length === 0 && (
        <p className="mt-10 text-center text-muted">
          {props.filter === "review" ? "검수할 앱이 없어요." : "없어요."}
        </p>
      )}
      <ul className="mt-4 space-y-2">
        {items?.map((it) => (
          <li key={it.id}>
            <Link
              to={`/admin/store/${it.id}`}
              className="flex items-center gap-3 rounded-[18px] border border-line bg-surface p-3 transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <span aria-hidden className="text-3xl">
                {it.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{it.name}</span>
                <span className="block truncate text-[13px] text-muted">
                  {it.nick} · {TEMPLATE_CATEGORY_LABEL[it.category]} · {it.submittedAt.slice(0, 10)}
                </span>
                <span className="mt-1 block">
                  <StatusPills item={it} />
                </span>
              </span>
              <CaretRight size={18} className="text-muted" />
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

type Act = "approve" | "reject" | "hide" | "restore" | "remove" | "thumb";
const ACT_DONE: Record<Act, string> = {
  approve: "승인했어요. 썸네일은 잠시 뒤 찍혀요.",
  reject: "반려했어요.",
  hide: "스토어에서 숨겼어요.",
  restore: "다시 보이게 했어요.",
  remove: "내렸어요.",
  thumb: "썸네일을 다시 찍고 있어요.",
};

export function AdminStoreItemScreen(props: { id: string }) {
  const toast = useToast();
  const [item, setItem] = useState<AdminStoreDetail | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState<"reject" | "remove" | null>(null);
  const reasonId = useId();

  const load = useCallback(() => {
    api.admin
      .get(props.id)
      .then((d) => {
        setItem(d);
        setErr(null);
      })
      .catch(setErr);
  }, [props.id]);
  useEffect(() => {
    load();
  }, [load]);

  if (isNotFound(err) && !item) return <NotFound />;
  if (!item) {
    return (
      <Page>
        <TopBar back={adminStoreUrl()} title="검수" />
        {err !== null ? <ErrorNote>{errorText(err)}</ErrorNote> : <Loading />}
      </Page>
    );
  }

  const run = async (act: Act) => {
    setBusy(true);
    try {
      const id = item.id;
      const why = reason.trim();
      if (act === "approve") await api.admin.approve(id);
      else if (act === "reject") await api.admin.reject(id, why);
      else if (act === "hide") await api.admin.hide(id);
      else if (act === "restore") await api.admin.restore(id);
      else if (act === "remove") await api.admin.remove(id, why);
      else await api.admin.retakeThumb(id);
      toast(ACT_DONE[act]);
      setAsking(null);
      setReason("");
      load();
    } catch (e) {
      toast(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const reviewing = item.pending;
  const live = item.status === "approved";
  const hidden = item.status === "hidden";

  return (
    <Page>
      <TopBar back={adminStoreUrl()} title="검수" />
      <Card>
        <div className="flex items-start gap-3">
          <span aria-hidden className="text-5xl">
            {item.emoji}
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[20px] leading-tight">{item.name}</h1>
            <p className="mt-1 text-[15px] text-muted">{item.description}</p>
            <p className="mt-1 text-[13px] text-muted">
              {item.nick} 님 · {TEMPLATE_CATEGORY_LABEL[item.category]} ·{" "}
              {reviewing ? `버전 ${item.version + 1} 검수` : `버전 ${item.version}`}
            </p>
            <div className="mt-2">
              <StatusPills item={item} />
            </div>
          </div>
        </div>
        {item.live && reviewing && (
          <p className="mt-3 rounded-md bg-bg px-3 py-2 text-[13px] text-muted">
            지금 게시 중: {item.live.emoji} {item.live.name} · {item.live.description} ·{" "}
            {item.live.nick} 님
          </p>
        )}
        {live && (
          <p className="mt-3 text-[13px]">
            <Link
              to={`/store/${storeTemplateId(item.id)}`}
              className="font-semibold text-accent underline-offset-4 hover:underline"
            >
              스토어에서 보기
            </Link>
            {!item.hasThumb && <span className="ml-2 text-muted">썸네일 없음</span>}
          </p>
        )}
      </Card>

      <section className="mt-5">
        <h2 className="mb-2 text-[17px]">
          {reviewing ? "검수할 코드로 써 보기" : "게시 중인 코드로 써 보기"}
        </h2>
        <p className="mb-2 text-[13px] text-muted">
          저장되지 않는 미리보기예요. 다른 사람의 이름·사진·연락처, 바깥 주소로 보내는 코드, 광고가
          없는지 봐 주세요.
        </p>
        <div className="flex h-[560px] flex-col overflow-hidden rounded-[20px] border border-line">
          <HtmlPreview html={item.html} secrets={null} title={item.name} me="운영자" />
        </div>
      </section>

      {item.reportList.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-[17px]">신고 {item.reportList.length}건</h2>
          <ul className="space-y-2">
            {item.reportList.map((r) => (
              <li
                key={`${r.createdAt}-${r.reason}`}
                className="rounded-md border border-line p-3 text-sm"
              >
                <span className="font-semibold">
                  {REPORT_REASON_LABEL[r.reason as ReportReason] ?? r.reason}
                </span>
                <span className="ml-2 text-muted">
                  {r.createdAt.slice(0, 16).replace("T", " ")}
                </span>
                {r.detail && <p className="mt-1 whitespace-pre-wrap text-muted">{r.detail}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-6 space-y-2 pb-10">
        {asking ? (
          <Card>
            <Label htmlFor={reasonId}>
              {asking === "reject"
                ? "반려 사유(만든 사람에게 보여요)"
                : "내리는 사유(만든 사람에게 보여요)"}
            </Label>
            <Textarea
              id={reasonId}
              value={reason}
              maxLength={STORE_REJECT_MAX}
              onChange={(e) => setReason(e.target.value)}
              placeholder="예: 다른 사람의 이름이 들어 있어요. 빼고 새 버전으로 올려 주세요."
            />
            <div className="mt-3 flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setAsking(null);
                  setReason("");
                }}
              >
                취소
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                disabled={busy || !reason.trim()}
                onClick={() => run(asking)}
              >
                {asking === "reject" ? "반려하기" : "내리기"}
              </Button>
            </div>
          </Card>
        ) : (
          <>
            {reviewing && (
              <div className="flex gap-2">
                <Button className="flex-1" disabled={busy} onClick={() => run("approve")}>
                  {live ? "새 버전 승인" : "승인하고 게시"}
                </Button>
                <Button
                  variant="secondary"
                  className="flex-1"
                  disabled={busy}
                  onClick={() => setAsking("reject")}
                >
                  반려
                </Button>
              </div>
            )}
            {hidden && (
              <Button className="w-full" disabled={busy} onClick={() => run("restore")}>
                문제없어요, 다시 보이게
              </Button>
            )}
            {(live || hidden) && (
              <div className="flex gap-2">
                {live && (
                  <Button
                    variant="secondary"
                    className="flex-1"
                    disabled={busy}
                    onClick={() => run("hide")}
                  >
                    잠시 숨기기
                  </Button>
                )}
                <Button
                  variant="secondary"
                  className="flex-1 text-red-700"
                  disabled={busy}
                  onClick={() => setAsking("remove")}
                >
                  스토어에서 내리기
                </Button>
              </div>
            )}
            {live && (
              <Button
                variant="ghost"
                className="w-full"
                disabled={busy}
                onClick={() => run("thumb")}
              >
                썸네일 다시 찍기
              </Button>
            )}
          </>
        )}
      </section>
    </Page>
  );
}
