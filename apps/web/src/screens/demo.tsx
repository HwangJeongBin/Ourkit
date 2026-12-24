import type { Template } from "@ourkit/schema";
import { ArrowRight, Lightning, LinkSimple, ShieldCheck, Storefront } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { HtmlPreview } from "../engines/html/preview";
import { cn } from "../lib/cn";
import { Link } from "../router";
import { Button } from "../ui/button";

/** 체험 화면에서 바로 눌러 볼 기본 앱(전부 HTML 앱이라 화면 안 실행 칸에서 돌아감) */
export const DEMO_APPS = [
  { id: "balance-game", emoji: "⚖️", name: "밸런스 게임" },
  { id: "dinner-menu", emoji: "🍽️", name: "저녁 메뉴" },
  { id: "roulette", emoji: "🎡", name: "룰렛" },
  { id: "chore-chart", emoji: "🧹", name: "집안일 당번" },
  { id: "one-to-25", emoji: "🔢", name: "1 to 25" },
  { id: "reaction", emoji: "⚡", name: "반응속도" },
] as const;

const FEATURES = [
  {
    icon: Storefront,
    title: "템플릿으로 바로 만들기",
    body: "가족·커플·친구 공간에 맞는 앱을 골라 1분 만에 만들어요. 직접 만든 HTML 앱도 올릴 수 있어요.",
  },
  {
    icon: LinkSimple,
    title: "링크 하나로 참여",
    body: "초대받은 사람은 링크만 열면 로그인 없이 같이 써요.",
  },
  {
    icon: Lightning,
    title: "실시간으로 같이",
    body: "한 사람이 누르면 모두의 화면에 바로 보여요.",
  },
  {
    icon: ShieldCheck,
    title: "격리된 실행 칸",
    body: "앱은 sandbox iframe 안에서만 돌고, 정해진 연결 다리로만 데이터를 주고받아요.",
  },
] as const;

/**
 * 로그인 없이 보는 체험 화면(/demo). 포트폴리오·소개 링크용.
 * 위: 무엇을 하는 서비스인지 한 줄 → 대표 앱을 화면 안에서 바로 실행(미리보기 실행 칸, 저장되지 않음)
 * → 기능 요약 → 스토어 둘러보기·시작하기. 노트북에서는 왼쪽 설명, 오른쪽 휴대폰 틀.
 */
export function DemoScreen() {
  const [active, setActive] = useState<string>(DEMO_APPS[0].id);
  const [loaded, setLoaded] = useState<Record<string, Template>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const tpl = loaded[active];
  // 실행 칸은 하나만 띄웁니다: 노트북은 오른쪽 휴대폰 틀, 그보다 좁으면 설명 사이
  const wide = useWide();

  useEffect(() => {
    if (loaded[active]) return;
    let off = false;
    setFailed(null);
    api.templates
      .get(active)
      .then((t) => {
        if (!off) setLoaded((m) => ({ ...m, [active]: t }));
      })
      .catch(() => {
        if (!off) setFailed(active);
      });
    return () => {
      off = true;
    };
  }, [active, loaded]);

  const picker = (
    <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
      {DEMO_APPS.map((a) => (
        <button
          key={a.id}
          type="button"
          aria-pressed={a.id === active}
          onClick={() => setActive(a.id)}
          className={cn(
            "inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm font-semibold transition",
            a.id === active
              ? "border-ink bg-ink text-white"
              : "border-line bg-surface text-ink hover:bg-bg",
          )}
        >
          <span aria-hidden>{a.emoji}</span>
          {a.name}
        </button>
      ))}
    </div>
  );

  const phone = (
    <div className="flex flex-col items-center">
      <div
        className={cn(
          "relative flex w-full flex-col overflow-hidden bg-white",
          "h-[64dvh] min-h-[460px] rounded-2xl border border-line shadow-sm",
          "lg:h-[min(760px,calc(100dvh-96px))] lg:w-[380px] lg:rounded-[44px] lg:border-[10px] lg:border-ink lg:shadow-xl",
        )}
        data-testid="demo-phone"
      >
        {tpl?.html ? (
          <HtmlPreview key={tpl.id} html={tpl.html} secrets={null} title={tpl.title} me="나" />
        ) : (
          <p className="m-auto px-6 text-center text-sm text-muted">
            {failed === active ? "앱을 불러오지 못했어요. 다시 골라 주세요." : "앱을 여는 중…"}
          </p>
        )}
      </div>
      <p className="mt-3 text-center text-xs text-muted">
        {tpl ? `${tpl.emoji} ${tpl.name} · ` : ""}체험 화면이라 여기서 한 일은 저장되지 않아요
      </p>
    </div>
  );

  return (
    <div className="mx-auto w-full max-w-md px-4 pb-16 pt-8 md:max-w-2xl lg:grid lg:max-w-6xl lg:grid-cols-[1fr_auto] lg:gap-16 lg:px-8 lg:pt-12">
      <div className="lg:py-6">
        <header>
          <div className="flex items-center gap-2 text-muted">
            <span className="text-3xl" aria-hidden>
              🧺
            </span>
            <span className="text-sm font-semibold">Ourkit · 로그인 없이 체험하기</span>
          </div>
          <h1 className="mt-4 text-3xl leading-tight md:text-4xl">
            가족·친구끼리만 쓰는
            <br />
            작은 앱을 1분 만에
          </h1>
          <p className="mt-3 text-muted md:text-lg">
            템플릿을 골라 우리만의 공간에 앱을 만들고, 링크로 불러 같이 써요. 아래에서 앱을 골라
            바로 눌러 보세요.
          </p>
        </header>

        <div className="mt-6">{picker}</div>

        {/* 휴대폰·패드에서는 설명 사이에 바로 실행 칸 */}
        {!wide && <div className="mt-4">{phone}</div>}

        <ul className="mt-10 grid gap-3 md:grid-cols-2">
          {FEATURES.map((f) => (
            <li key={f.title} className="rounded-xl border border-line bg-surface p-4">
              <f.icon size={22} className="text-accent" aria-hidden />
              <p className="mt-2 font-semibold">{f.title}</p>
              <p className="mt-1 text-sm text-muted">{f.body}</p>
            </li>
          ))}
        </ul>

        <div className="mt-8 flex flex-col gap-2 sm:flex-row">
          <Button asChild size="default" className="sm:flex-1">
            <Link to="/store">
              스토어에서 앱 더 둘러보기 <ArrowRight size={18} />
            </Link>
          </Button>
          <Button asChild variant="secondary" className="sm:flex-1">
            <Link to="/login?next=/">카카오로 시작하기</Link>
          </Button>
        </div>

        <p className="mt-8 text-xs leading-relaxed text-muted">
          React · TypeScript · Hono · Cloudflare Workers · Durable Objects · PostgreSQL · Capacitor
          <br />
          체험 화면의 앱도 실제 서비스와 같은 격리 규칙(sandbox)으로 실행돼요.{" "}
          <Link to="/privacy" className="underline">
            개인정보처리방침
          </Link>
        </p>
      </div>

      {wide && <div className="sticky top-6 self-start">{phone}</div>}
    </div>
  );
}

const WIDE = "(min-width: 1024px)";

/** Tailwind lg 이상인지 */
function useWide() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  useEffect(() => {
    const m = window.matchMedia(WIDE);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}
