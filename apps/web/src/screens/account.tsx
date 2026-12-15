import type { Me } from "@ourkit/schema";
import {
  CaretRight,
  ChartBar,
  ChatCircleText,
  DoorOpen,
  type Icon,
  LinkBreak,
  LockKey,
  ShieldCheck,
  ShieldStar,
  SignOut,
  Storefront,
  Trash,
  UserMinus,
  UsersThree,
  WarningCircle,
} from "@phosphor-icons/react";
import { type ReactNode, useEffect, useId, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { setTrackingEnabled, trackingEnabled } from "../lib/track";
import { Link } from "../router";
import { Confirm } from "../ui/confirm";
import { ErrorNote, Page, TopBar } from "../ui/page";
import { Switch } from "../ui/switch";

/** 탈퇴하면 어떻게 되는지(결정 2026-12-07: 기록은 남기고 이름만 지움). 서버 동작과 같게 유지합니다. */
const DELETE_STEPS: readonly { icon: Icon; text: string }[] = [
  {
    icon: DoorOpen,
    text: "들어가 있는 공간에서 모두 나가요. 공간의 소유자였다면 가장 먼저 들어온 멤버가 이어받아요.",
  },
  {
    icon: UsersThree,
    text: "다른 멤버와 함께 쓰던 공간에 남긴 기록과 사진은 그대로 남고, 이름은 '탈퇴한 사용자'로 보여요.",
  },
  { icon: Trash, text: "혼자 쓰던 공간(내 공간 포함)은 안의 앱·기록·사진까지 모두 지워져요." },
  { icon: LockKey, text: "나만 보는 저장 값은 지워져요." },
  {
    icon: Storefront,
    text: "스토어에 올린 앱은 모두 내려가고 별명도 지워져요. 이미 가져간 공간의 앱은 그대로 남아요.",
  },
  { icon: LinkBreak, text: "카카오 연결이 끊겨요. 다시 로그인하면 새 계정으로 시작해요." },
];

/** 개인정보처리방침도 같은 문장을 씁니다. */
export const WHAT_HAPPENS = DELETE_STEPS.map((s) => s.text);

const META = "text-[13px] text-[#5F5752]";
const ROW =
  "flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-bg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40";

export function AccountScreen(props: { me: Me; onLogout: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = props.me.displayName.trim() || "나";

  const remove = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.me.remove();
      props.onDeleted();
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page nav wide>
      <TopBar title="내 정보" />

      {/* 패드부터 왼쪽 프로필 카드(따라 내려옴)·오른쪽 메뉴 두 칸(결정 2026-12-15). 휴대폰은 한 줄로 쌓음 */}
      <div className="md:grid md:grid-cols-[240px_minmax(0,1fr)] md:items-start md:gap-8 lg:grid-cols-[280px_minmax(0,1fr)] lg:gap-10">
        <section className="flex items-center gap-4 rounded-[22px] bg-[#FFF0DC] p-5 md:sticky md:top-20 md:flex-col md:items-stretch md:gap-5 md:p-6">
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-full bg-white font-display text-[26px] text-[#D9480F] md:size-20 md:text-[36px]"
          >
            {Array.from(name)[0]}
          </span>
          <span className="min-w-0 flex-1 md:flex-none">
            <span className={cn("block", META)}>이름</span>
            <span className="block truncate font-display text-[24px] leading-tight">
              {props.me.displayName}
            </span>
          </span>
          <button
            type="button"
            onClick={props.onLogout}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-white px-4 md:h-11 text-[14px] font-semibold transition hover:bg-white/70 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <SignOut size={16} /> 로그아웃
          </button>
        </section>

        <div className="md:[&>section:first-child]:mt-0">
          <StoreSection />

          <Group title="도움과 의견">
            <Link to="/me/feedback" className={ROW}>
              <RowIcon icon={ChatCircleText} tint="bg-[#FDE8EE] text-[#D6336C]" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">의견 보내기</span>
                <span className={cn("block", META)}>불편한 점, 바라는 기능, 원하는 템플릿</span>
              </span>
              <CaretRight size={18} className="shrink-0 text-muted" />
            </Link>
          </Group>

          <UsageLogSection />

          <Group title="약관과 정책">
            <Link to="/privacy" className={ROW}>
              <RowIcon icon={ShieldCheck} tint="bg-[#E6F4EA] text-[#2B8A3E]" />
              <span className="min-w-0 flex-1 text-[15px] font-semibold">개인정보처리방침</span>
              <CaretRight size={18} className="shrink-0 text-muted" />
            </Link>
          </Group>

          <section
            className="mt-10 rounded-[22px] border border-red-100 bg-red-50/60 p-5"
            aria-labelledby="delete-account"
          >
            <div className="flex items-center gap-3">
              <RowIcon icon={UserMinus} tint="bg-white text-red-600" />
              <span className="min-w-0 flex-1">
                <h2 id="delete-account" className="text-[19px] leading-tight">
                  회원 탈퇴
                </h2>
                <span className={cn("block", META)}>탈퇴하면 이렇게 돼요</span>
              </span>
            </div>

            <ul className="mt-4 space-y-3 rounded-[18px] bg-white p-4">
              {DELETE_STEPS.map(({ icon: StepIcon, text }) => (
                <li key={text} className="flex gap-3 text-[15px] leading-relaxed text-ink/85">
                  <StepIcon size={20} className="mt-0.5 shrink-0 text-[#5F5752]" />
                  <span>{text}</span>
                </li>
              ))}
            </ul>

            <p className="mt-4 flex items-center gap-1.5 text-[14px] font-semibold text-red-700">
              <WarningCircle size={18} weight="fill" className="shrink-0" />
              탈퇴는 되돌릴 수 없어요.
            </p>

            {err && (
              <div className="mt-3">
                <ErrorNote>{err}</ErrorNote>
              </div>
            )}

            <Confirm
              trigger={
                <button
                  type="button"
                  disabled={busy}
                  className="mt-4 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full border border-red-200 bg-white text-[15px] font-semibold text-red-600 transition hover:bg-red-50 active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                >
                  <UserMinus size={18} /> 회원 탈퇴
                </button>
              }
              title="정말 탈퇴할까요?"
              description="함께 쓰던 공간의 기록은 '탈퇴한 사용자'로 남고, 혼자 쓰던 공간은 모두 지워져요. 되돌릴 수 없어요."
              confirmLabel="탈퇴하기"
              danger
              onConfirm={remove}
            />
          </section>
        </div>
      </div>
    </Page>
  );
}

/** 작은 제목 + 흰 둥근 카드 하나로 묶은 줄들 */
function Group(props: { title: string; children: ReactNode; note?: ReactNode }) {
  const id = useId();
  return (
    <section className="mt-8" aria-labelledby={id}>
      <h2
        id={id}
        className="mb-2 px-1 font-sans text-[13px] font-bold tracking-wide text-[#5F5752]"
      >
        {props.title}
      </h2>
      <div className="overflow-hidden rounded-[22px] border border-line bg-surface">
        {props.children}
      </div>
      {props.note && <p className={cn("mt-2 px-1 leading-relaxed", META)}>{props.note}</p>}
    </section>
  );
}

function RowIcon(props: { icon: Icon; tint: string }) {
  const I = props.icon;
  return (
    <span
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-full", props.tint)}
    >
      <I size={20} />
    </span>
  );
}

/** 사용 기록 보내지 않기(결정 2026-12-11). 이 기기에만 적용됩니다. */
function UsageLogSection() {
  const [off, setOff] = useState(() => !trackingEnabled());
  return (
    <Group
      title="사용 기록"
      note="어느 화면에서 막히는지, 어떤 오류가 나는지 알아서 Ourkit 을 고치는 데 써요. 남긴 글·사진·앱 코드·이름은 보내지 않고, 90일이 지나면 지워요."
    >
      <div className="flex items-center gap-3 px-4 py-3.5">
        <RowIcon icon={ChartBar} tint="bg-[#E7F0FF] text-[#1D5FD1]" />
        <label htmlFor="usage-log-off" className="min-w-0 flex-1 text-[15px] font-semibold">
          사용 기록 보내지 않기
          <span className={cn("block font-normal", META)}>이 기기에서만 적용돼요.</span>
        </label>
        <Switch
          id="usage-log-off"
          checked={off}
          onCheckedChange={(v) => {
            setOff(v);
            setTrackingEnabled(!v);
          }}
        />
      </div>
    </Group>
  );
}

/** 스토어에 올린 앱(스토어 2단계). 운영자에게만 검수함 입구가 더 보여요(서버가 판단). */
function StoreSection() {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    api.admin
      .me()
      .then(() => setAdmin(true))
      .catch(() => {});
  }, []);
  return (
    <Group title="스토어">
      <Link to="/me/store" className={ROW}>
        <RowIcon icon={Storefront} tint="bg-[#FFF0E0] text-[#C2570C]" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">스토어에 올린 앱</span>
          <span className={cn("block", META)}>직접 만든 앱을 올리고, 검수 결과를 봐요</span>
        </span>
        <CaretRight size={18} className="shrink-0 text-muted" />
      </Link>
      {admin && (
        <Link to="/admin/store" className={ROW}>
          <RowIcon icon={ShieldStar} tint="bg-[#EDE7FF] text-[#5B3FD1]" />
          <span className="min-w-0 flex-1 text-[15px] font-semibold">스토어 검수함(운영자)</span>
          <CaretRight size={18} className="shrink-0 text-muted" />
        </Link>
      )}
    </Group>
  );
}
