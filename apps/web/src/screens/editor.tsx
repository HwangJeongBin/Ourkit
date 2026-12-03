import { type EngineId, QnaConfig } from "@ourkit/schema";
import { Eye, PencilSimple } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { createMemoryDataApi } from "../engines/memory-data";
import { type QnaDraft, QnaEditor, validateQnaDraft } from "../engines/qna/editor";
import { QnaRunner } from "../engines/qna/runner";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { useAppTheme } from "../lib/theme";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { BottomBar, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

type Target =
  | { mode: "create"; spaceId: string; templateId: string }
  | { mode: "edit"; appId: string };

interface Loaded {
  engine: EngineId;
  draft: QnaDraft;
  /** 수정일 때 마지막으로 읽은 버전 */
  version: number | null;
  back: string;
}

/** 템플릿으로 새 앱 만들기 / 기존 앱 고치기. 저장하기 전에는 서버에 아무것도 만들지 않습니다. */
export function EditorScreen(props: { target: Target }) {
  const t = props.target;
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<QnaDraft | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [previewKey, setPreviewKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = t.mode === "create" ? `${t.spaceId}/${t.templateId}` : t.appId;

  // biome-ignore lint/correctness/useExhaustiveDependencies: key 가 대상을 대표합니다
  useEffect(() => {
    (async () => {
      if (t.mode === "create") {
        const tpl = await api.templates.get(t.templateId);
        return {
          engine: tpl.engine,
          draft: { title: tpl.title, config: QnaConfig.parse({ ...tpl.config, theme: tpl.theme }) },
          version: null,
          back: `/s/${t.spaceId}/new`,
        };
      }
      const app = await api.apps.get(t.appId);
      if (app.myRole === "member") throw new Error("forbidden");
      return {
        engine: app.engine,
        draft: { title: app.title, config: QnaConfig.parse(app.config) },
        version: app.version,
        back: `/a/${app.id}`,
      };
    })()
      .then((l) => {
        setLoaded(l);
        setDraft(l.draft);
      })
      .catch((e) =>
        setErr(
          e instanceof Error && e.message === "forbidden"
            ? "이 앱을 고칠 권한이 없어요. 만든 사람이나 편집자만 고칠 수 있어요."
            : errorText(e),
        ),
      );
  }, [key]);

  useAppTheme(draft?.config.theme);
  // 미리보기 탭을 열 때마다 빈 메모리 저장소로 새로 시작
  // biome-ignore lint/correctness/useExhaustiveDependencies: previewKey 가 바뀔 때 새로 만듭니다
  const previewData = useMemo(() => createMemoryDataApi("나 (미리보기)"), [previewKey]);

  if (!loaded || !draft) {
    return err ? (
      <Page>
        <TopBar back={t.mode === "create" ? `/s/${t.spaceId}/new` : `/a/${t.appId}`} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    ) : (
      <Loading />
    );
  }
  if (loaded.engine !== "qna") {
    return (
      <Page>
        <TopBar back={loaded.back} />
        <p className="py-16 text-center text-muted">이 앱의 편집 화면은 준비 중이에요.</p>
      </Page>
    );
  }

  const save = async () => {
    const problem = validateQnaDraft(draft);
    if (problem) {
      setErr(problem);
      setTab("edit");
      return;
    }
    setBusy(true);
    setErr(null);
    const body = { title: draft.title.trim(), config: draft.config };
    try {
      if (t.mode === "create") {
        const app = await api.apps.create(t.spaceId, {
          engine: loaded.engine,
          templateId: t.templateId,
          ...body,
        });
        toast("앱을 만들었어요");
        navigate(`/a/${app.id}`, { replace: true });
      } else {
        await api.apps.update(t.appId, { version: loaded.version ?? 0, ...body });
        toast("저장했어요");
        navigate(`/a/${t.appId}`, { replace: true });
      }
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page>
      <TopBar back={loaded.back} title={t.mode === "create" ? "새 앱 만들기" : "앱 고치기"} />
      <div role="tablist" className="mb-5 grid grid-cols-2 rounded-lg bg-ink/5 p-1">
        {(
          [
            ["edit", "편집", PencilSimple],
            ["preview", "미리보기", Eye],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              if (id === "preview") setPreviewKey((k) => k + 1);
              setTab(id);
            }}
            className={cn(
              "flex h-10 items-center justify-center gap-1.5 rounded-md text-[15px] font-semibold",
              tab === id ? "bg-surface shadow-sm" : "text-muted",
            )}
          >
            <Icon size={18} /> {label}
          </button>
        ))}
      </div>
      {err && (
        <div className="mb-4">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      {tab === "edit" ? (
        <QnaEditor value={draft} onChange={setDraft} />
      ) : (
        <div>
          <p className="mb-3 rounded-md bg-accent/10 px-3 py-2 text-sm text-ink">
            미리보기예요. 여기서 쓴 답은 저장되지 않아요.
          </p>
          <QnaRunner
            key={previewKey}
            title={draft.title || "제목 없음"}
            config={draft.config}
            data={previewData}
            viewer={{ kind: "preview", canManage: true, visibility: null }}
          />
        </div>
      )}
      <BottomBar>
        <Button size="lg" onClick={save} disabled={busy}>
          {t.mode === "create" ? "저장하고 공간에 올리기" : "저장"}
        </Button>
      </BottomBar>
    </Page>
  );
}
