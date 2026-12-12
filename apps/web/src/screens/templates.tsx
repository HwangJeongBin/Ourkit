import {
  SPACE_KIND_LABEL,
  type SpaceKind,
  TEMPLATE_CATEGORY_LABEL,
  type TemplateSummary,
  isGroupSpace,
  templatesForSpace,
} from "@ourkit/schema";
import { CaretRight } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { track } from "../lib/track";
import { Link } from "../router";
import { Card } from "../ui/card";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";

export function TemplatesScreen(props: { spaceId: string }) {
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
  const { fit, others } = loaded ? templatesForSpace(list, kind) : { fit: [], others: [] };
  const group = kind === null || isGroupSpace(kind);

  return (
    <Page>
      <TopBar back={`/s/${props.spaceId}`} title="템플릿 고르기" />
      <p className="text-[15px] text-muted">
        {group
          ? "마음에 드는 템플릿을 골라 우리에게 맞게 조금만 바꾸면 돼요."
          : "링크로 누구나 참여할 수 있는 템플릿이에요."}
      </p>
      {group ? (
        <Link to={`/s/${props.spaceId}/ai`} className="mt-4 block">
          <AiCard hint="ChatGPT나 Claude에게 부탁해 원하는 앱을 직접 만들어요." />
        </Link>
      ) : (
        // 직접 만든 앱의 링크 공개는 별도 실행 주소가 생기는 4-4에서 엽니다.
        <div className="mt-4" aria-disabled="true">
          <AiCard hint="직접 만든 앱을 누구나 쓰게 하는 기능을 준비하고 있어요." locked />
        </div>
      )}
      {err && <ErrorNote>{err}</ErrorNote>}
      {!loaded && !err ? (
        <Loading />
      ) : (
        loaded && (
          <>
            {group && kind && (
              <h2 className="mt-6 text-sm font-semibold text-muted">
                {SPACE_KIND_LABEL[kind]} 템플릿
              </h2>
            )}
            <TemplateList spaceId={props.spaceId} kind={kind} list={fit} showCategory={false} />
            {others.length > 0 && (
              <>
                <h2 className="mt-6 text-sm font-semibold text-muted">다른 템플릿</h2>
                <TemplateList spaceId={props.spaceId} kind={kind} list={others} showCategory />
              </>
            )}
          </>
        )
      )}
      {/* 템플릿은 계속 늘어나요: 원하는 것을 바로 요청(4+1) */}
      <Link to={`/me/feedback?type=template&space=${props.spaceId}`} className="mt-6 block">
        <Card className="flex items-center gap-3 border-dashed hover:bg-bg">
          <span className="text-3xl" aria-hidden>
            💌
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold">원하는 템플릿이 없나요?</span>
            <span className="mt-0.5 block text-sm text-muted">
              알려 주시면 만들어 볼게요. 템플릿은 계속 늘어나요.
            </span>
          </span>
          <CaretRight size={18} className="text-muted" />
        </Card>
      </Link>
    </Page>
  );
}

function AiCard(props: { hint: string; locked?: boolean }) {
  return (
    <Card
      className={
        props.locked
          ? "flex items-center gap-3 opacity-60"
          : "flex items-center gap-3 border-accent/40 bg-accent/5 hover:bg-accent/10"
      }
    >
      <span className="text-4xl" aria-hidden>
        🪄
      </span>
      <span className="min-w-0 flex-1">
        <span className="font-semibold">
          AI로 만들기
          {props.locked && (
            <span className="ml-1.5 rounded-full bg-ink/5 px-2 py-0.5 text-xs font-normal text-muted">
              곧 열려요
            </span>
          )}
        </span>
        <span className="mt-0.5 block text-sm text-muted">{props.hint}</span>
      </span>
      {!props.locked && <CaretRight size={18} className="text-muted" />}
    </Card>
  );
}

function TemplateList(props: {
  spaceId: string;
  kind: SpaceKind | null;
  list: TemplateSummary[];
  showCategory: boolean;
}) {
  return (
    <ul className="mt-2 space-y-2">
      {props.list.map((t) => (
        <li key={t.id}>
          <Link
            to={`/s/${props.spaceId}/new/${t.id}`}
            className="block"
            onClick={() =>
              track(
                { name: "tpl_open", props: {} },
                { template: t.id, ...(props.kind && { spaceKind: props.kind }) },
              )
            }
          >
            <Card className="flex items-center gap-3 hover:bg-bg">
              <span className="text-4xl" aria-hidden>
                {t.emoji}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="font-semibold">{t.name}</span>
                  {(props.showCategory || t.category === "all") && (
                    <span className="shrink-0 rounded-full bg-ink/5 px-2 py-0.5 text-xs text-muted">
                      {TEMPLATE_CATEGORY_LABEL[t.category]}
                    </span>
                  )}
                </span>
                <span className="mt-0.5 block text-sm text-muted">{t.description}</span>
              </span>
              <CaretRight size={18} className="text-muted" />
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  );
}
