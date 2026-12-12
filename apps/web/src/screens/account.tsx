import type { Me } from "@ourkit/schema";
import { CaretRight, ChatCircleText, SignOut, UserMinus } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { setTrackingEnabled, trackingEnabled } from "../lib/track";
import { Link } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Confirm } from "../ui/confirm";
import { ErrorNote, Page, TopBar } from "../ui/page";
import { Switch } from "../ui/switch";

/** 탈퇴하면 어떻게 되는지(결정 2026-12-07: 기록은 남기고 이름만 지움). 서버 동작과 같게 유지합니다. */
export const WHAT_HAPPENS = [
  "들어가 있는 공간에서 모두 나가요. 공간의 소유자였다면 가장 먼저 들어온 멤버가 이어받아요.",
  "다른 멤버와 함께 쓰던 공간에 남긴 기록과 사진은 그대로 남고, 이름은 '탈퇴한 사용자'로 보여요.",
  "혼자 쓰던 공간(내 공간 포함)은 안의 앱·기록·사진까지 모두 지워져요.",
  "나만 보는 저장 값은 지워져요.",
  "카카오 연결이 끊겨요. 다시 로그인하면 새 계정으로 시작해요.",
];

export function AccountScreen(props: { me: Me; onLogout: () => void; onDeleted: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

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
    <Page>
      <TopBar back="/" title="내 정보" />
      <Card className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-muted">이름</span>
          <span className="block truncate font-semibold">{props.me.displayName}</span>
        </span>
        <Button variant="secondary" size="sm" onClick={props.onLogout}>
          <SignOut size={16} /> 로그아웃
        </Button>
      </Card>

      <Link to="/me/feedback" className="mt-3 block">
        <Card className="flex items-center gap-3 hover:bg-bg">
          <ChatCircleText size={24} className="shrink-0 text-accent" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">의견 보내기</span>
            <span className="block text-sm text-muted">불편한 점, 바라는 기능, 원하는 템플릿</span>
          </span>
          <CaretRight size={18} className="text-muted" />
        </Card>
      </Link>

      <UsageLogSection />

      <p className="mt-10 text-sm text-muted">
        <Link to="/privacy" className="underline">
          개인정보처리방침
        </Link>
      </p>

      <section className="mt-10" aria-labelledby="delete-account">
        <h2 id="delete-account" className="text-lg font-semibold">
          회원 탈퇴
        </h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[15px] text-muted">
          {WHAT_HAPPENS.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ul>
        <p className="mt-2 text-[15px] text-muted">탈퇴는 되돌릴 수 없어요.</p>
        {err && (
          <div className="mt-3">
            <ErrorNote>{err}</ErrorNote>
          </div>
        )}
        <Confirm
          trigger={
            <Button variant="ghost" className="mt-4 text-red-600" disabled={busy}>
              <UserMinus size={18} /> 회원 탈퇴
            </Button>
          }
          title="정말 탈퇴할까요?"
          description="함께 쓰던 공간의 기록은 '탈퇴한 사용자'로 남고, 혼자 쓰던 공간은 모두 지워져요. 되돌릴 수 없어요."
          confirmLabel="탈퇴하기"
          danger
          onConfirm={remove}
        />
      </section>
    </Page>
  );
}

/** 사용 기록 보내지 않기(결정 2026-12-11). 이 기기에만 적용됩니다. */
function UsageLogSection() {
  const [off, setOff] = useState(() => !trackingEnabled());
  return (
    <section className="mt-10" aria-labelledby="usage-log">
      <h2 id="usage-log" className="text-lg font-semibold">
        사용 기록
      </h2>
      <p className="mt-2 text-[15px] text-muted">
        어느 화면에서 막히는지, 어떤 오류가 나는지 알아서 Ourkit 을 고치는 데 써요. 남긴 글·사진·앱
        코드·이름은 보내지 않고, 90일이 지나면 지워요.
      </p>
      <Card className="mt-3 flex items-center gap-3">
        <label htmlFor="usage-log-off" className="min-w-0 flex-1 font-medium">
          사용 기록 보내지 않기
          <span className="block text-sm font-normal text-muted">이 기기에서만 적용돼요.</span>
        </label>
        <Switch
          id="usage-log-off"
          checked={off}
          onCheckedChange={(v) => {
            setOff(v);
            setTrackingEnabled(!v);
          }}
        />
      </Card>
    </section>
  );
}
