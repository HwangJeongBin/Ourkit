import { House, type Icon, Storefront, UserCircle } from "@phosphor-icons/react";
import { cn } from "../lib/cn";
import { Link } from "../router";

type Tab = "home" | "store" | "account";

const TABS: readonly { id: Tab; to: string; label: string; icon: Icon }[] = [
  { id: "home", to: "/", label: "내 공간", icon: House },
  { id: "store", to: "/store", label: "스토어", icon: Storefront },
  { id: "account", to: "/me", label: "내 정보", icon: UserCircle },
];

/**
 * 하단 탭(결정 2026-12-14: 내 공간 / 스토어 / 내 정보). 이 세 화면에서만 보이고,
 * 공간·앱·링크 화면처럼 한 가지 일을 하는 화면에서는 숨깁니다.
 * 노트북(lg)에서는 왼쪽에 붙은 세로 메뉴가 됩니다(결정 2026-12-15). 화면은 Page nav 로 비켜 앉아요.
 */
export function TabBar(props: { current: Tab }) {
  return (
    <nav
      aria-label="주요 메뉴"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:inset-y-0 lg:right-auto lg:w-60 lg:border-r lg:border-t-0 lg:px-3 lg:pb-0"
    >
      <Link
        to="/"
        className="hidden h-20 items-center px-3 font-display text-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 lg:flex"
      >
        Ourkit
      </Link>
      <ul className="mx-auto flex max-w-md lg:mx-0 lg:max-w-none lg:flex-col lg:gap-1">
        {TABS.map((t) => {
          const on = t.id === props.current;
          const I = t.icon;
          return (
            <li key={t.id} className="flex-1 lg:flex-none">
              <Link
                to={t.to}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex h-16 flex-col items-center justify-center gap-0.5 text-[12px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40",
                  "lg:h-12 lg:flex-row lg:justify-start lg:gap-3 lg:rounded-xl lg:px-3 lg:text-[15px]",
                  on
                    ? "text-accent lg:bg-accent/10"
                    : "text-muted hover:text-ink lg:hover:bg-ink/5",
                )}
              >
                <I size={26} weight={on ? "fill" : "regular"} />
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
