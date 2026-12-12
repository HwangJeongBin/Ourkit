import type { AppDetail } from "@ourkit/schema";
import { PencilSimple, ShareNetwork } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { ENGINE_UI, themeOf } from "../engines";
import { HtmlRunner } from "../engines/html/runner";
import { openedFromPush, useAppRunLog } from "../lib/app-track";
import { errorText } from "../lib/errors";
import { LiveContext, useLive } from "../lib/live";
import { useAppTheme } from "../lib/theme";
import { Link } from "../router";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { PushMuteButton } from "../ui/push";
import { DeleteAppIconButton } from "./delete-app";

/** 공간 멤버가 앱을 쓰는 화면. standalone 이면 앱 셸(위 막대) 없이 엔진 화면만(앱 WebView 용). */
export function AppScreen(props: { appId: string; standalone: boolean }) {
  const [app, setApp] = useState<AppDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const data = useMemo(() => api.apps.data(props.appId), [props.appId]);
  // 앱을 열 수 있을 때만 실시간 연결(바뀌면 바로 다시 불러옴)
  const live = useLive(app ? `/v1/apps/${app.id}/live` : null);
  const runLog = useAppRunLog(props.appId);
  const log = app
    ? runLog.start({
        engine: app.engine,
        templateId: app.templateId,
        via: openedFromPush(`/a/${props.appId}`) ? "push" : "space",
      })
    : undefined;
  // HTML 앱은 실행 칸이 다 떴을 때, 나머지는 앱 정보를 받아 그릴 수 있을 때 열린 것으로
  useEffect(() => {
    if (app && app.engine !== "html") log?.opened();
  }, [app, log]);

  useEffect(() => {
    setApp(null);
    api.apps
      .get(props.appId)
      .then(setApp)
      .catch((e) => setErr(errorText(e)));
  }, [props.appId]);
  useAppTheme(themeOf(app?.config));

  if (!app) {
    return err ? (
      <Page>
        {!props.standalone && <TopBar back="/" />}
        <ErrorNote>{err}</ErrorNote>
      </Page>
    ) : (
      <Loading />
    );
  }
  const Runner = ENGINE_UI[app.engine]?.Runner;
  const canManage = app.myRole !== "member";
  const topBar = (
    <TopBar
      back={`/s/${app.spaceId}`}
      title={app.engine === "html" ? app.title : undefined}
      right={
        <>
          <PushMuteButton kind="app" id={app.id} />
          {canManage && (
            <Link
              to={`/a/${app.id}/edit`}
              aria-label="앱 고치기"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5"
            >
              <PencilSimple size={22} />
            </Link>
          )}
          <Link
            to={`/a/${app.id}/share`}
            aria-label="공유"
            className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5"
          >
            <ShareNetwork size={22} />
          </Link>
          <DeleteAppIconButton app={app} />
        </>
      }
    />
  );

  // 직접 만든 앱은 화면 전체 너비·높이를 실행 칸에 줍니다.
  if (app.engine === "html") {
    return (
      <LiveContext.Provider value={live}>
        <div className="flex h-[100dvh] flex-col">
          {!props.standalone && <div className="px-4">{topBar}</div>}
          <HtmlRunner
            as={{ kind: "member", appId: app.id }}
            title={app.title}
            showErrors={canManage}
            log={log}
          />
        </div>
      </LiveContext.Provider>
    );
  }

  return (
    <LiveContext.Provider value={live}>
      <Page>
        {!props.standalone && topBar}
        {Runner ? (
          <Runner
            title={app.title}
            config={app.config}
            data={data}
            viewer={{ kind: "member", canManage, visibility: null, level: null }}
          />
        ) : (
          <p className="py-16 text-center text-muted">이 앱은 준비 중이에요.</p>
        )}
      </Page>
    </LiveContext.Provider>
  );
}
