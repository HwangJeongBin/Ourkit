import { RUN_SANDBOX } from "@ourkit/schema";
import { WarningCircle } from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../api";
import { errorText } from "../../lib/errors";
import { Button } from "../../ui/button";
import { createBridge } from "./bridge";
import { type RunError, readRunMessage } from "./messages";

/** 표가 만료돼 새로 받는 일을 화면이 그려지기 전까지 몇 번까지 할지(무한 반복 방지) */
const MAX_RENEW = 2;
/** 화면에 모아 두는 오류 수 */
const MAX_ERRORS = 30;

/**
 * HTML 앱 실행 칸. 실행 표를 받아 격리된 iframe(/run/h/{ticket})으로 엽니다.
 * - 메시지는 우리 iframe 창의 출처 없는 칸에서 온 것만 받습니다(readRunMessage).
 * - 표가 만료되면(앱이 오래 열려 있다 새로고침한 경우 등) 새 표로 다시 엽니다.
 * - 오류는 만든 사람·편집자에게만 개수와 내용을 보여 줍니다(복사·AI 수정 요청은 2-6).
 * - 연결 다리(window.ourkit) 호출은 bridge.ts 가 이 앱·이 사람으로 고정해 처리합니다.
 */
export function HtmlRunner(props: { appId: string; title: string; showErrors: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const renewals = useRef(0);
  const [src, setSrc] = useState<string | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [failure, setFailure] = useState<string | null>(null);
  const [errors, setErrors] = useState<RunError[]>([]);
  const [openErrors, setOpenErrors] = useState(false);
  const bridge = useMemo(
    () =>
      createBridge(
        { data: api.apps.data(props.appId), html: api.apps.htmlData(props.appId) },
        { title: props.title },
      ),
    [props.appId, props.title],
  );

  const open = useCallback(async () => {
    setState("loading");
    setFailure(null);
    try {
      const t = await api.apps.run(props.appId);
      setErrors([]);
      setSrc(`/run/h/${t.ticket}`);
    } catch (e) {
      setFailure(errorText(e));
      setState("failed");
    }
  }, [props.appId]);

  useEffect(() => {
    renewals.current = 0;
    void open();
  }, [open]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const m = readRunMessage(e, frame.current?.contentWindow);
      if (!m) return;
      if (m.type === "loaded") {
        renewals.current = 0;
        setState("ready");
      } else if (m.type === "expired") {
        if (renewals.current < MAX_RENEW) {
          renewals.current++;
          void open();
        } else {
          setFailure("앱을 열 수 없어요. 앱이 지워졌거나 공간에서 나갔을 수 있어요.");
          setState("failed");
        }
      } else if (m.type === "failed") {
        setFailure("앱을 불러오지 못했어요. 잠시 뒤에 다시 열어 주세요.");
        setState("failed");
      } else if (m.type === "call") {
        // 결과는 물어본 그 창에만 돌려줍니다(출처 없는 칸이라 targetOrigin 은 "*" 만 가능).
        const win = e.source as Window;
        void bridge(m.method, m.args).then((r) => {
          win.postMessage({ __ourkit: 1, type: "result", id: m.id, ...r }, "*");
        });
      } else {
        const { kind, message, where } = m;
        setErrors((xs) => (xs.length >= MAX_ERRORS ? xs : [...xs, { kind, message, where }]));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [open, bridge]);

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
      {props.showErrors && errors.length > 0 && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-end gap-2 p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          {openErrors && (
            <ul className="pointer-events-auto max-h-60 w-full max-w-md overflow-auto rounded-md bg-ink/90 p-3 text-xs text-white shadow-lg">
              {errors.map((x, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: 오류는 순서대로 쌓이기만 합니다
                <li key={i} className="break-words py-1">
                  {x.where && <span className="opacity-60">[{x.where}] </span>}
                  {x.message}
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => setOpenErrors((v) => !v)}
            className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1.5 text-sm font-semibold text-white shadow"
          >
            <WarningCircle size={16} weight="fill" />
            오류 {errors.length}
            {errors.length >= MAX_ERRORS ? "+" : ""}
          </button>
        </div>
      )}
    </div>
  );
}
