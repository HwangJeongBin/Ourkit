import type { Me } from "@ourkit/schema";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { SESSION_EVENT, saveSessionToken } from "./lib/session";
import { useScreenTracking } from "./lib/track";
import { matchRoute, navigate, usePath } from "./router";
import { AccountScreen } from "./screens/account";
import { AppScreen } from "./screens/app";
import { FeedbackScreen } from "./screens/feedback";
import { HomeScreen } from "./screens/home";
import { EditAppScreen } from "./screens/html-edit";
import { HtmlMakeScreen } from "./screens/html-make";
import { InviteScreen } from "./screens/invite";
import { LinkScreen } from "./screens/link";
import { LoginScreen } from "./screens/login";
import { NewAppScreen } from "./screens/new-app";
import { PrivacyScreen } from "./screens/privacy";
import { PublicPageScreen } from "./screens/public-page";
import { ShareScreen } from "./screens/share";
import { SpaceScreen } from "./screens/space";
import { TemplatesScreen } from "./screens/templates";
import { Loading, Page } from "./ui/page";
import { ToastProvider } from "./ui/toast";

function useMe() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const reload = useCallback(() => {
    api.me
      .get()
      .then(setMe)
      .catch(() => setMe(null));
  }, []);
  useEffect(reload, []);
  // 앱: 시스템 브라우저 로그인에서 돌아와 토큰을 받았을 때
  useEffect(() => {
    window.addEventListener(SESSION_EVENT, reload);
    return () => window.removeEventListener(SESSION_EVENT, reload);
  }, [reload]);
  return { me, reload };
}

/** 로그인 없이 보는 화면 */
const OPEN_SCREENS = new Set(["link", "publicPage", "privacy", "invite", "login", "notFound"]);

/** 사용 기록에 남길 화면 이름. 로그인이 필요한 화면을 로그인 전에 열면 로그인 화면이 보이므로 login. */
function shownScreen(route: string, me: Me | null | undefined): string | null {
  if (OPEN_SCREENS.has(route)) return route;
  if (me === undefined) return null;
  return me ? route : "login";
}

export function App() {
  return (
    <ToastProvider>
      <Routes />
    </ToastProvider>
  );
}

function Routes() {
  const path = usePath();
  const route = matchRoute(path);
  const { me, reload } = useMe();
  useScreenTracking(shownScreen(route.name, me));

  // 링크 참여는 로그인과 상관없으니 /me 를 기다리지 않습니다.
  if (route.name === "link") {
    return <LinkScreen key={route.token} token={route.token} standalone={route.standalone} />;
  }
  if (route.name === "publicPage")
    return <PublicPageScreen key={route.token} token={route.token} />;
  if (route.name === "privacy") return <PrivacyScreen />;
  if (me === undefined) return <Loading />;
  if (route.name === "invite") return <InviteScreen token={route.token} me={me} onLogin={reload} />;
  if (route.name === "login") {
    return <LoginScreen next={route.next} error={route.error} onLogin={reload} />;
  }
  if (route.name === "notFound") {
    return (
      <Page className="pt-24 text-center text-muted">
        <p>페이지를 찾을 수 없어요.</p>
      </Page>
    );
  }
  // 여기부터는 로그인이 필요한 화면
  if (!me) return <LoginScreen next={path} error={null} onLogin={reload} />;

  const logout = async () => {
    await api.auth.logout();
    await saveSessionToken(null);
    reload();
    navigate("/", { replace: true });
  };

  switch (route.name) {
    case "home":
      return <HomeScreen me={me} />;
    case "account":
      return (
        <AccountScreen
          me={me}
          onLogout={logout}
          onDeleted={async () => {
            await saveSessionToken(null);
            reload();
            navigate("/login?error=account_deleted", { replace: true });
          }}
        />
      );
    case "feedback":
      return <FeedbackScreen key={path} kind={route.kind} spaceId={route.spaceId} />;
    case "space":
      return <SpaceScreen key={route.spaceId} spaceId={route.spaceId} me={me} />;
    case "templates":
      return <TemplatesScreen spaceId={route.spaceId} />;
    case "newApp":
      return (
        <NewAppScreen
          key={path}
          spaceId={route.spaceId}
          templateId={route.templateId}
          myName={me.displayName}
        />
      );
    case "makeApp":
      return <HtmlMakeScreen key={route.spaceId} spaceId={route.spaceId} myName={me.displayName} />;
    case "editApp":
      return <EditAppScreen key={path} appId={route.appId} me={me} />;
    case "app":
      return <AppScreen key={route.appId} appId={route.appId} standalone={route.standalone} />;
    case "share":
      return <ShareScreen key={route.appId} appId={route.appId} />;
  }
}
