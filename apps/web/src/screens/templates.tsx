import {
  SPACE_KIND_LABEL,
  type SpaceKind,
  type StoreSort,
  type TemplateSummary,
  isGroupSpace,
  sortTemplates,
  templatesForSpace,
} from "@ourkit/schema";
import { CaretRight, Storefront } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Card } from "../ui/card";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { storeUrl } from "./store";
import { CardGrid, SortControl, StoreCard } from "./store-parts";

/** 새 앱 만들기에서 먼저 보여 줄 추천 수 */
const PICKS = 4;

export function TemplatesScreen(props: { spaceId: string; sort: StoreSort }) {
  const [list, setList] = useState<TemplateSummary[] | null>(null);
  const [kind, setKind] = useState<SpaceKind | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // 목록을 본 일은 공간마다 한 번만(StrictMode 두 번 실행에도)
  const viewed = useRef<string | null>(null);
  useEffect(() => {
    Promise.all([api.templates.list(), api.spaces.get(props.spaceId)])
      .then(([t, s]) => {
        setList(t.templates);
        setKind(s.kind);
        if (viewed.current !== props.spaceId) {
          viewed.current = props.spaceId;
          track({ name: "tpl_list_view", props: { category: s.kind } }, { spaceKind: s.kind });
        }
      })
      .catch((e) => setErr(errorText(e)));
  }, [props.spaceId]);

  const loaded = list !== null && kind !== null;
  // 이 공간에 어울리는 앱 몇 개만 먼저, 나머지는 스토어에서(결정 2026-12-14).
  // 정렬은 스토어와 같이 인기순(기본)·최신순·이름순, 주소에 남김
  const picks = loaded
    ? sortTemplates(templatesForSpace(list, kind).fit, props.sort).slice(0, PICKS)
    : [];
  const pickSort = (x: StoreSort) =>
    navigate(`/s/${props.spaceId}/new${x === "popular" ? "" : `?sort=${x}`}`, { replace: true });
  const group = kind === null || isGroupSpace(kind);

  return (
    <Page>
      <TopBar back={`/s/${props.spaceId}`} title="새 앱 만들기" />
      <p className="text-[15px] text-muted">
        {group
          ? "AI로 직접 만들거나, 스토어의 앱을 골라 우리에게 맞게 바꿔 써요."
          : "링크로 누구나 참여할 수 있는 앱이에요."}
      </p>
      <Link to={`/s/${props.spaceId}/ai`} className="mt-4 block">
        <AiCard
          hint={
            group
              ? "ChatGPT 같은 AI에게 부탁해 원하는 앱을 직접 만들어요."
              : "직접 만든 앱도 링크로 누구나 쓰게 할 수 있어요."
          }
        />
      </Link>
      {err && <ErrorNote>{err}</ErrorNote>}
      {!loaded && !err ? (
        <Loading />
      ) : (
        loaded && (
          <section aria-labelledby="picks-title">
            <div className="mb-3 mt-7 flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
              <h2 id="picks-title" className="text-[19px]">
                {group ? `${SPACE_KIND_LABEL[kind]}에 어울리는 앱` : "링크로 누구나 쓰는 앱"}
              </h2>
              <SortControl current={props.sort} onPick={pickSort} />
            </div>
            <CardGrid>
              {picks.map((t) => (
                <li key={t.id}>
                  <StoreCard
                    template={t}
                    to={`/s/${props.spaceId}/new/${t.id}`}
                    hideCategory={t.category === kind}
                    onClick={() =>
                      track({ name: "tpl_open", props: {} }, { template: t.id, spaceKind: kind })
                    }
                  />
                </li>
              ))}
            </CardGrid>
            <Link
              to={storeUrl({
                category: group ? kind : null,
                sort: props.sort,
                spaceId: props.spaceId,
              })}
              className="mt-3 flex h-12 items-center justify-center gap-1.5 rounded-[16px] border border-line bg-surface text-[15px] font-semibold shadow-sm transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
            >
              <Storefront size={19} weight="fill" className="text-accent" aria-hidden />
              스토어에서 더 보기
            </Link>
          </section>
        )
      )}
      {/* 스토어의 앱은 계속 늘어나요: 원하는 것을 바로 요청(4+1) */}
      <Link to={`/me/feedback?type=template&space=${props.spaceId}`} className="mt-8 block">
        <Card className="flex items-center gap-3 border-dashed hover:bg-bg">
          <span className="text-3xl" aria-hidden>
            💌
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold">원하는 앱이 없나요?</span>
            <span className="mt-0.5 block text-sm text-muted">
              알려 주시면 만들어 볼게요. 스토어의 앱은 계속 늘어나요.
            </span>
          </span>
          <CaretRight size={18} className="text-muted" />
        </Card>
      </Link>
    </Page>
  );
}

function AiCard(props: { hint: string }) {
  return (
    <Card className="flex items-center gap-3 border-accent/40 bg-accent/5 hover:bg-accent/10">
      <span className="text-4xl" aria-hidden>
        🪄
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold">AI로 만들기</span>
        <span className="mt-0.5 block text-sm text-muted">{props.hint}</span>
      </span>
      <CaretRight size={18} className="text-muted" />
    </Card>
  );
}
