import { ArrowLeft } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { cn } from "../lib/cn";
import { Link } from "../router";
import { TabBar } from "./tab-bar";

/**
 * 모바일 우선 화면 틀: 가운데 정렬, 좌우 16px 여백(결정 2026-12-15: 기기 크기마다 맞는 화면).
 * - 기본: 휴대폰 폭(max-w-md). 입력 양식·로그인·앱 실행처럼 넓으면 보기 나쁜 화면.
 * - wide: 패드(md)에서 3xl, 노트북(lg)에서 5xl까지 넓힘. 카드 격자를 보여 주는 화면.
 * - nav: 하단 탭이 있는 화면(둘러보는 화면). 탭을 함께 그리고, 노트북에서는 탭이 왼쪽 메뉴(w-60)가
 *   되어 그만큼 비켜 앉음. 어느 탭이 켜질지는 주소로 정함(lib/tabs).
 */
export function Page(props: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
  nav?: boolean;
}) {
  const inner = (
    <div
      className={cn(
        "mx-auto w-full max-w-md px-4 pb-28 pt-2",
        props.wide && "md:max-w-3xl md:px-6 lg:max-w-5xl lg:px-8",
        props.nav && "lg:pb-16",
        props.className,
      )}
    >
      {props.children}
    </div>
  );
  if (!props.nav) return inner;
  return (
    <div className="lg:pl-60">
      {inner}
      <TabBar />
    </div>
  );
}

/** 카드 격자 칸 수: 휴대폰 2, 패드 3, 노트북 4. wide 화면 안에서 씁니다. */
export const CARD_COLS = "grid-cols-2 md:grid-cols-3 lg:grid-cols-4";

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

/** 화면 맨 아래 고정 주 버튼 영역. nav: 하단 탭이 있는 화면이라 탭 바로 위에 얹음(Page 는 pb-44) */
export function BottomBar(props: { children: ReactNode; className?: string; nav?: boolean }) {
  return (
    <div
      className={cn(
        "fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-bg via-bg to-bg/0 pb-[max(16px,env(safe-area-inset-bottom))] pt-6",
        props.nav && "bottom-[calc(4rem+env(safe-area-inset-bottom))] pb-3",
        props.className,
      )}
    >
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
