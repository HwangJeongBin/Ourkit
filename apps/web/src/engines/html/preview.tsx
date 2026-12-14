import { type HtmlSecrets, RUN_SANDBOX } from "@ourkit/schema";
import { X } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createBridge } from "./bridge";
import { type RunError, readRunMessage } from "./messages";
import { createPreviewApi } from "./preview-data";
import { previewDocument } from "./preview-doc";
import { MAX_ERRORS, ProblemBanner } from "./problem-banner";

/**
 * 올리기 전 미리보기 실행 칸. 운영 실행 칸과 같은 격리(sandbox)·보안 규칙·연결 코드로 열고,
 * 연결 다리 호출은 메모리 저장소로 처리합니다(저장되지 않음). 오류는 늘 보여 줍니다.
 */
export function HtmlPreview(props: {
  html: string;
  secrets: HtmlSecrets | null;
  title: string;
  me: string;
  /** 사용 기록용: 실행 오류가 날 때마다, 고쳐 달라는 글을 복사했을 때 */
  onRunError?: (e: RunError) => void;
  onFixCopy?: () => void;
  /** 있으면 오류 배너에 "Ourkit에 이 오류 알리기" */
  onReport?: (errors: RunError[]) => Promise<void>;
  /** 실행 칸이 연결 코드를 불러왔을 때(스토어 썸네일 찍기) */
  onLoaded?: () => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [errors, setErrors] = useState<RunError[]>([]);
  const doc = useMemo(
    () => previewDocument(props.html, props.title, window.location.origin),
    [props.html, props.title],
  );
  // 문서가 바뀔 때마다 새 번호(iframe·오류 알림을 새로 시작)
  // biome-ignore lint/correctness/useExhaustiveDependencies: doc 가 바뀔 때만 올립니다
  const run = useMemo(() => Math.random().toString(36).slice(2), [doc]);
  // 문서가 바뀌면(다시 열기) 저장소도 새로 시작합니다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: doc 가 바뀔 때만 새로 만듭니다
  const bridge = useMemo(
    () => createBridge(createPreviewApi({ me: props.me, secrets: props.secrets }), props),
    [doc],
  );

  const onRunError = useRef(props.onRunError);
  onRunError.current = props.onRunError;
  const onLoaded = useRef(props.onLoaded);
  onLoaded.current = props.onLoaded;
  useEffect(() => {
    setErrors([]);
    const onMessage = (e: MessageEvent) => {
      const m = readRunMessage(e, frame.current?.contentWindow);
      if (!m) return;
      if (m.type === "loaded") {
        // 방: 미리보기는 나 혼자 있는 방
        const people = [{ name: props.me, isMe: true }];
        (e.source as Window).postMessage({ __ourkit: 1, type: "people", people }, "*");
        onLoaded.current?.();
      } else if (m.type === "call") {
        const win = e.source as Window;
        void bridge(m.method, m.args).then((r) => {
          win.postMessage({ __ourkit: 1, type: "result", id: m.id, ...r }, "*");
        });
      } else if (m.type === "error") {
        const { kind, message, where } = m;
        onRunError.current?.({ kind, message, where });
        setErrors((xs) => (xs.length >= MAX_ERRORS ? xs : [...xs, { kind, message, where }]));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [bridge, props.me]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <iframe
        ref={frame}
        key={run}
        srcDoc={doc}
        title={props.title}
        sandbox={RUN_SANDBOX}
        referrerPolicy="no-referrer"
        className="min-h-0 w-full flex-1 border-0 bg-white"
      />
      <ProblemBanner key={run} errors={errors} onCopy={props.onFixCopy} onReport={props.onReport} />
    </div>
  );
}

/** 화면 전체를 덮는 미리보기(맨 아래에 올리기 버튼 자리) */
export function PreviewSheet(props: {
  html: string;
  secrets: HtmlSecrets | null;
  title: string;
  me: string;
  onClose: () => void;
  children?: ReactNode;
  onRunError?: (e: RunError) => void;
  onFixCopy?: () => void;
  /** 있으면 오류 배너에 "Ourkit에 이 오류 알리기" */
  onReport?: (errors: RunError[]) => Promise<void>;
  /** 위쪽 줄 닫기 버튼 옆(예: "잘 안 되나요?") */
  headerExtra?: ReactNode;
}) {
  return (
    <section className="fixed inset-0 z-30 flex flex-col bg-bg" aria-label="미리보기">
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        <span className="min-w-0 flex-1 truncate text-sm">
          <b>미리보기</b>
          <span className="text-muted"> · 여기서 한 일은 저장되지 않아요</span>
        </span>
        {props.headerExtra}
        <button
          type="button"
          aria-label="미리보기 닫기"
          onClick={props.onClose}
          className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5"
        >
          <X size={22} />
        </button>
      </div>
      <HtmlPreview
        html={props.html}
        secrets={props.secrets}
        title={props.title}
        me={props.me}
        onRunError={props.onRunError}
        onFixCopy={props.onFixCopy}
        onReport={props.onReport}
      />
      {props.children && (
        <div className="flex shrink-0 gap-2 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3">
          {props.children}
        </div>
      )}
    </section>
  );
}
