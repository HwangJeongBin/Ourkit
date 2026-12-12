import { OurkitApiError } from "@ourkit/client";
import { HtmlSecrets, RUN_SANDBOX } from "@ourkit/schema";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RUN_ORIGIN, WEB_ORIGIN, api, linkApi } from "../../api";
import type { AppRunLog } from "../../lib/app-track-core";
import { errorText } from "../../lib/errors";
import { type LiveChannel, useLiveChannel } from "../../lib/live";
import { IS_APP } from "../../lib/native";
import { Button } from "../../ui/button";
import { type BridgeApi, createBridge, liveRoom } from "./bridge";
import { type RunError, readRunMessage } from "./messages";
import { MAX_ERRORS, ProblemBanner } from "./problem-banner";

/**
 * 만든 사람·편집자용 비밀 읽기·저장(앱 안 설정 화면). 서버가 권한을 다시 확인합니다.
 * 그사이 다른 사람이 앱을 고쳤으면(409) 한 번 다시 읽어 저장합니다.
 */
export function manageSecrets(appId: string): NonNullable<BridgeApi["manage"]> {
  const read = async () => {
    const a = await api.apps.get(appId);
    return { version: a.version, secrets: HtmlSecrets.parse(a.privateConfig ?? {}) };
  };
  return {
    secrets: async () => (await read()).secrets,
    saveSecrets: async (next) => {
      for (let i = 0; ; i++) {
        const { version } = await read();
        try {
          await api.apps.update(appId, { version, privateConfig: next });
          return;
        } catch (e) {
          if (i >= 1 || !(e instanceof OurkitApiError) || e.status !== 409) throw e;
        }
      }
    },
  };
}

/** 표가 만료돼 새로 받는 일을 화면이 그려지기 전까지 몇 번까지 할지(무한 반복 방지) */
const MAX_RENEW = 2;

/** 누구로 여는지: 공간 멤버(appId) 또는 링크 참여자(링크 token, 기본 템플릿 앱만) */
export type RunAs = { kind: "member"; appId: string } | { kind: "link"; token: string };

function connect(
  kind: RunAs["kind"],
  id: string,
  showErrors: boolean,
  live: () => LiveChannel | null,
) {
  const room = liveRoom(live);
  if (kind === "link") {
    const c = linkApi(id);
    return {
      issue: c.run,
      bridge: { data: c.data, html: c.htmlData, room } satisfies BridgeApi,
    };
  }
  return {
    issue: () => api.apps.run(id),
    bridge: {
      data: api.apps.data(id),
      html: api.apps.htmlData(id),
      room,
      ...(showErrors && { manage: manageSecrets(id) }),
    } satisfies BridgeApi,
  };
}

/** 실행 칸 iframe 주소. 별도 실행 주소가 있으면 그곳, 없으면 웹은 같은 주소·앱은 운영 웹 주소 */
export function runFrameSrc(
  ticket: string,
  o: { runOrigin: string; webOrigin: string; isApp: boolean; here: string } = {
    runOrigin: RUN_ORIGIN,
    webOrigin: WEB_ORIGIN,
    isApp: IS_APP,
    here: window.location.origin,
  },
): string {
  const base = o.runOrigin || (o.isApp ? o.webOrigin : "");
  return base ? `${base}/run/h/${ticket}?parent=${encodeURIComponent(o.here)}` : `/run/h/${ticket}`;
}

/**
 * HTML 앱 실행 칸. 실행 표를 받아 격리된 iframe(/run/h/{ticket})으로 엽니다.
 * - 메시지는 우리 iframe 창의 출처 없는 칸에서 온 것만 받습니다(readRunMessage).
 * - 표가 만료되면(앱이 오래 열려 있다 새로고침한 경우 등) 새 표로 다시 엽니다.
 * - 오류는 만든 사람·편집자에게만 "문제가 생겼어요"와 AI 고치기 문장 복사로 보여 줍니다.
 * - 연결 다리(window.ourkit) 호출은 bridge.ts 가 이 앱·이 사람으로 고정해 처리합니다.
 * - 실시간 연결(화면이 맡음)의 "바뀜"과 연결 상태를 실행 칸에 전합니다. 실행 칸의 watch 가 다시 읽습니다.
 * - 방(ourkit.room): 지금 있는 사람·받은 신호를 실행 칸에 전하고, 보내기는 연결 다리 room.send 로 받습니다.
 */
export function HtmlRunner(props: {
  as: RunAs;
  title: string;
  showErrors: boolean;
  /** 사용 기록(앱 열림·실행 오류·연결 다리 실패) */
  log?: AppRunLog;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const renewals = useRef(0);
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [failure, setFailure] = useState<string | null>(null);
  const [errors, setErrors] = useState<RunError[]>([]);
  const kind = props.as.kind;
  const id = props.as.kind === "member" ? props.as.appId : props.as.token;
  const live = useLiveChannel();
  const logRef = useRef(props.log);
  logRef.current = props.log;
  // 연결은 화면이 맡고 늦게 생길 수 있어, 방 신호는 보낼 때의 연결을 씁니다.
  const liveRef = useRef(live);
  liveRef.current = live;
  const conn = useMemo(
    () => connect(kind, id, props.showErrors, () => liveRef.current),
    [kind, id, props.showErrors],
  );
  const bridge = useMemo(
    () => createBridge(conn.bridge, { title: props.title }),
    [conn, props.title],
  );

  // 실행 칸에 보내는 알림(내용 없음: 무엇이 바뀌었는지만). 출처 없는 칸이라 targetOrigin 은 "*" 만 가능
  const toFrame = useCallback((m: Record<string, unknown>) => {
    frame.current?.contentWindow?.postMessage({ __ourkit: 1, ...m }, "*");
  }, []);
  const liveState = useCallback(() => {
    toFrame({ type: "live", open: live?.status() === "open" });
    // 방(⑫ 3-3): 실행 칸이 늦게 열려도 지금 있는 사람을 바로 알 수 있게 마지막 목록을 다시 보냅니다.
    const people = live?.people();
    if (people) toFrame({ type: "people", people });
  }, [live, toFrame]);
  useEffect(() => {
    if (!live) return;
    const offs = [
      live.on("changed", (target, name) => toFrame({ type: "changed", target, name })),
      // 끊긴 사이 놓친 바뀜이 있을 수 있어 모두 다시 읽게 합니다.
      live.on("reconnected", () => toFrame({ type: "changed", target: null, name: "" })),
      live.on("status", liveState),
      live.on("people", (people) => toFrame({ type: "people", people })),
      live.on("signal", (data, from) => toFrame({ type: "signal", data, from })),
    ];
    return () => {
      for (const off of offs) off();
    };
  }, [live, toFrame, liveState]);

  // 겹친 요청(빠른 다시 열기·개발 모드의 두 번 실행)은 마지막 것만 반영합니다.
  const latest = useRef(0);
  const open = useCallback(async () => {
    const mine = ++latest.current;
    setState("loading");
    setFailure(null);
    try {
      const t = await conn.issue();
      if (mine !== latest.current) return;
      setErrors([]);
      // 운영은 실행 칸을 별도 주소(RUN_ORIGIN)에서 엽니다 — 직접 만든 코드가 본 주소에서 돌지 않게.
      // 앱은 화면이 https://localhost 등이라 부모 출처를 알려 줍니다(웹은 서버가 본 주소로 정함).
      setSrc(runFrameSrc(t.ticket));
    } catch (e) {
      if (mine !== latest.current) return;
      setFailure(errorText(e));
      setState("failed");
    }
  }, [conn]);

  useEffect(() => {
    renewals.current = 0;
    void open();
  }, [open]);

  // 새로고침·창 닫기·다른 화면으로 갈 때 기다리던 localStorage 저장을 바로 보냄
  useEffect(() => {
    const flush = () => bridge.flush();
    const onHide = () => document.visibilityState === "hidden" && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onHide);
      flush();
    };
  }, [bridge]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = readRunMessage(e, frame.current?.contentWindow);
      if (!m) return;
      if (m.type === "loaded") {
        renewals.current = 0;
        setState("ready");
        liveState();
        logRef.current?.opened();
      } else if (m.type === "expired") {
        if (renewals.current < MAX_RENEW) {
          renewals.current++;
          void open();
        } else {
          setFailure(
            kind === "link"
              ? "앱을 열 수 없어요. 링크가 꺼졌거나 새 링크로 바뀌었을 수 있어요."
              : "앱을 열 수 없어요. 앱이 지워졌거나 공간에서 나갔을 수 있어요.",
          );
          setState("failed");
        }
      } else if (m.type === "failed") {
        setFailure("앱을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.");
        setState("failed");
      } else if (m.type === "call") {
        // 결과는 물어본 그 창에만 돌려줍니다(출처 없는 칸이라 targetOrigin 은 "*" 만 가능).
        const win = e.source as Window;
        void bridge(m.method, m.args).then((r) => {
          if (!r.ok) logRef.current?.sdkFail(m.method, r.error.code);
          win.postMessage({ __ourkit: 1, type: "result", id: m.id, ...r }, "*");
        });
      } else {
        const { kind, message, where } = m;
        logRef.current?.runError(kind, message);
        setErrors((xs) => (xs.length >= MAX_ERRORS ? xs : [...xs, { kind, message, where }]));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open, bridge, kind, liveState]);

  if (state === "failed") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16 text-center">
        <p className="text-muted">{failure}</p>
        <Button
          variant="secondary"
          onClick={() => {
            renewals.current = 0;
            void open();
          }}
        >
          다시 열기
        </Button>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {src && (
        <iframe
          ref={frame}
          key={src}
          src={src}
          title={props.title}
          sandbox={RUN_SANDBOX}
          referrerPolicy="no-referrer"
          className="min-h-0 w-full flex-1 border-0 bg-white"
          // 연결 코드가 loaded 를 못 보내는 경우(스크립트가 막힌 HTML 등)에도 화면은 보여 줍니다.
          onLoad={() => setState((s) => (s === "loading" ? "ready" : s))}
        />
      )}
      {state === "loading" && (
        <p className="absolute inset-x-0 top-0 bg-bg py-16 text-center text-muted">불러오는 중…</p>
      )}
      {props.showErrors && <ProblemBanner key={src} errors={errors} />}
    </div>
  );
}
