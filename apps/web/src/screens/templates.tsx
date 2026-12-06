import { TEMPLATE_CATEGORY_LABEL, type TemplateSummary } from "@ourkit/schema";
import { CaretRight } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { Link } from "../router";
import { Card } from "../ui/card";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";

export function TemplatesScreen(props: { spaceId: string }) {
  const [list, setList] = useState<TemplateSummary[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.templates
      .list()
      .then((r) => setList(r.templates))
      .catch((e) => setErr(errorText(e)));
  }, []);

  return (
    <Page>
      <TopBar back={`/s/${props.spaceId}`} title="템플릿 고르기" />
      <p className="text-[15px] text-muted">
        마음에 드는 템플릿을 골라 우리에게 맞게 조금만 바꾸면 돼요.
      </p>
      <Link to={`/s/${props.spaceId}/ai`} className="mt-4 block">
        <Card className="flex items-center gap-3 border-accent/40 bg-accent/5 hover:bg-accent/10">
          <span className="text-4xl" aria-hidden>
            🪄
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold">AI로 만들기</span>
            <span className="mt-0.5 block text-sm text-muted">
              ChatGPT나 Claude에게 부탁해 원하는 앱을 직접 만들어요.
            </span>
          </span>
          <CaretRight size={18} className="text-muted" />
        </Card>
      </Link>
      {err && <ErrorNote>{err}</ErrorNote>}
      {list === null && !err ? (
        <Loading />
      ) : (
        <ul className="mt-4 space-y-2">
          {list?.map((t) => (
            <li key={t.id}>
              <Link to={`/s/${props.spaceId}/new/${t.id}`} className="block">
                <Card className="flex items-center gap-3 hover:bg-bg">
                  <span className="text-4xl" aria-hidden>
                    {t.emoji}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="font-semibold">{t.name}</span>
                      <span className="rounded-full bg-ink/5 px-2 py-0.5 text-xs text-muted">
                        {TEMPLATE_CATEGORY_LABEL[t.category]}
                      </span>
                    </span>
                    <span className="mt-0.5 block text-sm text-muted">{t.description}</span>
                  </span>
                  <CaretRight size={18} className="text-muted" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-6 text-center text-sm text-muted">템플릿은 앞으로 더 늘어나요.</p>
    </Page>
  );
}
