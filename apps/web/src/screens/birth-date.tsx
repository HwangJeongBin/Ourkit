import { OurkitApiError } from "@ourkit/client";
import { type FormEvent, useState } from "react";
import { api } from "../api";
import { isUnder14Device, markUnder14Device } from "../lib/age-check";
import { errorText } from "../lib/errors";
import { saveSessionToken } from "../lib/session";
import { Link } from "../router";
import { Button } from "../ui/button";
import { ErrorNote, Page } from "../ui/page";

const select =
  "h-11 w-full rounded-md border border-line bg-surface px-2 text-[15px] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40";

/** 한국 시간으로 올해 */
function thisYear() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).getUTCFullYear();
}

function daysIn(year: number, month: number) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * 생년월일 넣기(결정 2026-12-14). 로그인한 뒤 생년월일이 없으면 다른 화면보다 먼저 보입니다.
 * - 몇 살부터 무엇을 쓸 수 있는지는 미리 알리지 않습니다(기준에 맞춰 넣지 않게).
 * - 한 번 넣으면 앱에서 못 바꿉니다(서버도 두 번째는 거절).
 * - 만 14세 미만이면 서버가 계정을 지우고, 이 기기에 표시를 남겨 다른 날짜로 바로 다시 넣지 못하게 합니다.
 */
export function BirthDateScreen(props: { onDone: () => void; onLogout: () => Promise<void> }) {
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [day, setDay] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(isUnder14Device);

  if (blocked) {
    return (
      <Page className="flex min-h-dvh flex-col justify-center text-center">
        <div className="text-5xl" aria-hidden>
          🧺
        </div>
        <h1 className="mt-4 text-xl font-semibold">Ourkit 에 가입할 수 없어요</h1>
        <p className="mt-3 text-muted">
          Ourkit 은 만 14세 이상만 가입할 수 있어요. 받은 정보는 바로 지웠어요.
        </p>
        {/* 만 14세 미만은 보호자 동의 대신 가입 없는 링크 참여로(결정 2026-12-14) */}
        <section
          aria-labelledby="no-signup-title"
          className="mt-6 rounded-lg border border-line bg-surface p-4 text-left"
        >
          <h2 id="no-signup-title" className="font-semibold">
            가입하지 않아도 함께 쓸 수 있어요
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            <li>보호자나 선생님에게 앱 링크를 보내 달라고 해요.</li>
            <li>링크를 열면 로그인 없이 보고, 앱에 따라 체크하거나 함께 적을 수 있어요.</li>
            <li>이름을 적는 칸에는 진짜 이름 대신 별명을 써요.</li>
          </ul>
        </section>
        <Button className="mt-8" size="lg" onClick={() => void props.onLogout()}>
          확인
        </Button>
      </Page>
    );
  }

  const y = Number(year);
  const m = Number(month);
  const maxDay = y && m ? daysIn(y, m) : 31;
  const ready = !!(year && month && day) && Number(day) <= maxDay;
  const top = thisYear();
  const years = Array.from({ length: 101 }, (_, i) => top - i);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api.me.setBirthDate(`${year}-${pad(m)}-${pad(Number(day))}`);
      props.onDone();
    } catch (e) {
      if (e instanceof OurkitApiError && e.code === "under_14") {
        markUnder14Device();
        await saveSessionToken(null);
        setBlocked(true);
      } else if (e instanceof OurkitApiError && e.code === "conflict") {
        // 다른 기기에서 이미 넣었음
        props.onDone();
      } else {
        setErr(errorText(e));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page className="flex min-h-dvh flex-col justify-center">
      <form onSubmit={submit} className="space-y-6">
        <div>
          <h1 className="text-2xl font-semibold">생년월일을 알려 주세요</h1>
          <p className="mt-2 text-muted">처음 한 번만 물어봐요.</p>
        </div>
        <fieldset className="grid grid-cols-[1.4fr_1fr_1fr] gap-2">
          <legend className="sr-only">생년월일</legend>
          <select
            aria-label="태어난 해"
            className={select}
            value={year}
            onChange={(e) => setYear(e.target.value)}
          >
            <option value="">년</option>
            {years.map((v) => (
              <option key={v} value={v}>
                {v}년
              </option>
            ))}
          </select>
          <select
            aria-label="태어난 달"
            className={select}
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          >
            <option value="">월</option>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                {v}월
              </option>
            ))}
          </select>
          <select
            aria-label="태어난 날"
            className={select}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          >
            <option value="">일</option>
            {Array.from({ length: maxDay }, (_, i) => i + 1).map((v) => (
              <option key={v} value={v}>
                {v}일
              </option>
            ))}
          </select>
        </fieldset>
        <div className="rounded-lg border border-line bg-surface p-3 text-sm leading-relaxed text-muted">
          <p>
            <b className="text-ink">생년월일 수집·이용 안내</b>
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            <li>받는 것: 생년월일</li>
            <li>쓰는 곳: 가입할 수 있는 나이인지 확인하고, 나이에 맞는 기능을 보여 줄 때</li>
            <li>보관: 탈퇴할 때까지</li>
          </ul>
          <p className="mt-2">
            한 번 넣으면 앱에서 바꿀 수 없어요. 사실과 다르게 넣으면 이용이 제한될 수 있어요.
            동의하지 않으면 Ourkit 을 쓸 수 없어요.{" "}
            <Link to="/privacy" className="underline">
              개인정보처리방침
            </Link>
          </p>
        </div>
        {err && <ErrorNote>{err}</ErrorNote>}
        <div className="space-y-2">
          <Button type="submit" size="lg" className="w-full" disabled={!ready || busy}>
            동의하고 시작하기
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => void props.onLogout()}
          >
            로그아웃
          </Button>
        </div>
      </form>
    </Page>
  );
}
