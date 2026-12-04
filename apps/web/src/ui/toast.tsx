import { createContext, useCallback, useContext, useRef, useState } from "react";

const ToastCtx = createContext<(msg: string) => void>(() => {});

/** 화면 아래에 잠깐 떴다 사라지는 안내(예: "링크를 복사했어요"). */
export function ToastProvider(props: { children: React.ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const show = useCallback((m: string) => {
    setMsg(m);
    clearTimeout(timer.current);
    // 긴 안내는 읽을 시간을 더 줌
    timer.current = setTimeout(() => setMsg(null), Math.max(2200, m.length * 90));
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {props.children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4"
      >
        {msg && (
          <div className="max-w-sm rounded-2xl bg-neutral-900/90 px-4 py-2.5 text-center text-sm font-medium text-white shadow-lg">
            {msg}
          </div>
        )}
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
