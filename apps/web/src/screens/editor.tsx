import type { AppDetail, EngineId, Template } from "@ourkit/schema";
import { Eye, PencilSimple } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { ENGINE_UI } from "../engines";
import { createMemoryDataApi } from "../engines/memory-data";
import type { DraftSource, EngineDraft } from "../engines/types";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { useAppTheme } from "../lib/theme";
import { track } from "../lib/track";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { BottomBar, ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";
import { DeleteAppSection } from "./delete-app";

type Target =
  /** template: 이미 불러온 템플릿(있으면 다시 받지 않음) */
  | { mode: "create"; spaceId: string; templateId: string; template?: Template }
  /** app: 이미 불러온 앱(있으면 다시 받지 않음) */
  | { mode: "edit"; appId: string; app?: AppDetail };

interface Loaded {
  engine: EngineId;
  draft: EngineDraft;
  /** 수정일 때 마지막으로 읽은 버전 */
  version: number | null;
  back: string;
  /** 고치기일 때 앱(지우기 버튼용) */
  app: { id: string; spaceId: string; myRole: string } | null;
}

/** 템플릿으로 새 앱 만들기 / 기존 앱 고치기. 저장하기 전에는 서버에 아무것도 만들지 않습니다. */
export function EditorScreen(props: { target: Target }) {
  const t = props.target;
  const toast = useToast();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<EngineDraft | null>(null);
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [previewKey, setPreviewKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const key = t.mode === "create" ? `${t.spaceId}/${t.templateId}` : t.appId;

  // biome-ignore lint/correctness/useExhaustiveDependencies: key 가 대상을 대표합니다
  useEffect(() => {
    (async (): Promise<Loaded> => {
      let engine: EngineId;
      let src: DraftSource;
      let version: number | null = null;
      let back: string;
      let target: Loaded["app"] = null;
      if (t.mode === "create") {
        const tpl = t.template ?? (await api.templates.get(t.templateId));
        engine = tpl.engine;
        src = {
          title: tpl.title,
          config: { ...tpl.config, theme: tpl.theme },
          privateConfig: tpl.privateConfig ?? null,
          seed: tpl.seed ?? null,
        };
        back = `/s/${t.spaceId}/new`;
      } else {
        const app = t.app ?? (await api.apps.get(t.appId));
        if (app.myRole === "member") throw new Error("forbidden");
        engine = app.engine;
        src = {
          title: app.title,
          config: app.config,
          privateConfig: app.privateConfig,
          seed: null,
        };
        version = app.version;
        back = `/a/${app.id}`;
        target = { id: app.id, spaceId: app.spaceId, myRole: app.myRole };
      }
      const ui = ENGINE_UI[engine];
      if (!ui) throw new Error("unsupported");
      return { engine, draft: ui.toDraft(src), version, back, app: target };
    })()
      .then((l) => {
        setLoaded(l);
        setDraft(l.draft);
      })
      .catch((e) =>
        setErr(
          e instanceof Error && e.message === "forbidden"
            ? "이 앱을 고칠 권한이 없어요. 만든 사람이나 편집자만 고칠 수 있어요."
            : e instanceof Error && e.message === "unsupported"
              ? "이 앱의 편집 화면은 준비 중이에요."
              : errorText(e),
        ),
      );
  }, [key]);

  useAppTheme(draft?.config.theme);
  const ui = loaded ? ENGINE_UI[loaded.engine] : undefined;
  // 미리보기 탭을 열 때마다 메모리 저장소로 새로 시작(처음 기록·서버 처리 흉내 포함)
  // biome-ignore lint/correctness/useExhaustiveDependencies: previewKey 가 바뀔 때만 새로 만듭니다
  const previewData = useMemo(
    () =>
      createMemoryDataApi({
        authorName: "나 (미리보기)",
        ...(ui && draft ? ui.preview?.(draft) : {}),
      }),
    [previewKey],
  );

  if (!loaded || !draft || !ui) {
    return err ? (
      <Page>
        <TopBar back={t.mode === "create" ? `/s/${t.spaceId}/new` : `/a/${t.appId}`} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    ) : (
      <Loading />
    );
  }
  const { Editor, Runner } = ui;

  const save = async () => {
    const problem = ui.validate(draft);
    if (problem) {
      setErr(problem);
      setTab("edit");
      return;
    }
    setBusy(true);
    setErr(null);
    const body = { title: draft.title.trim(), ...ui.toBody(draft, t.mode) };
    try {
      if (t.mode === "create") {
        const app = await api.apps.create(t.spaceId, {
          engine: loaded.engine,
          templateId: t.templateId,
          ...body,
        });
        track({ name: "tpl_create", props: {} }, { template: t.templateId });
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
        <>
          <Editor value={draft} onChange={setDraft} mode={t.mode} />
          {loaded.app && <DeleteAppSection app={loaded.app} />}
        </>
      ) : (
        <div>
          <p className="mb-3 rounded-md bg-accent/10 px-3 py-2 text-sm text-ink">
            미리보기예요. 여기서 한 일은 저장되지 않아요.
          </p>
          <Runner
            key={previewKey}
            title={draft.title || "제목 없음"}
            config={draft.config}
            data={previewData}
            viewer={{ kind: "preview", canManage: true, visibility: null, level: null }}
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
