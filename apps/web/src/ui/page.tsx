import { ArrowLeft } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Link } from "../router";

/** 모바일 우선 화면 틀: 가운데 정렬, 최대 너비 md, 좌우 16px 여백. */
export function Page(props: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("mx-auto w-full max-w-md px-4 pb-28 pt-2", props.className)}>
      {props.children}
    </div>
  );
}

/** 화면 위쪽 막대: 뒤로 가기 + 제목 + 오른쪽 동작 */
export function TopBar(props: { back?: string; title?: ReactNode; right?: ReactNode }) {
  return (
    <div className="sticky top-0 z-20 -mx-4 mb-2 flex h-14 items-center gap-1 bg-bg/90 px-2 backdrop-blur">
      {props.back ? (
        <Link
          to={props.back}
          aria-label="뒤로"
          className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5"
        >
          <ArrowLeft size={22} />
        </Link>
      ) : (
        <span className="w-2" />
      )}
      <div className="min-w-0 flex-1 truncate text-[17px] font-semibold">{props.title}</div>
      <div className="flex items-center gap-1">{props.right}</div>
    </div>
  );
}

/** 화면 맨 아래 고정 주 버튼 영역 */
export function BottomBar(props: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg via-bg to-bg/0 pb-[max(16px,env(safe-area-inset-bottom))] pt-6">
      <div className="mx-auto flex max-w-md gap-2 px-4">{props.children}</div>
    </div>
  );
}

export function Loading() {
  return <p className="py-16 text-center text-muted">불러오는 중…</p>;
}

export function ErrorNote(props: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
      {props.children}
    </p>
  );
}
