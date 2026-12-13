import { type FormEvent, useEffect, useState } from "react";
import { DEV_LOGIN, api } from "../api";
import { ageConfirmed, setAgeConfirmed } from "../lib/age-check";
import { startAppLogin } from "../lib/app-login";
import { shouldTryAutoLogin } from "../lib/auto-login";
import { errorText } from "../lib/errors";
import { IS_APP } from "../lib/native";
import { saveSessionToken } from "../lib/session";
import { track } from "../lib/track";
import { Link, navigate } from "../router";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ErrorNote, Page } from "../ui/page";

const KAKAO_BUTTON = "w-full bg-[#FEE500] text-[#191919] hover:bg-[#FEE500]/90";

/** 오류가 아니라 안내만 보여 줄 error 값 */
const QUIET_ERRORS = new Set(["auto_login_failed", "account_deleted"]);

export function LoginScreen(props: { next: string; error: string | null; onLogin: () => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [age14, setAge14] = useState(ageConfirmed);
  // 스토어 심사용 로그인: 바구니를 5번 누르면 코드 칸이 나옵니다(심사 안내에 적음).
  const [taps, setTaps] = useState(0);
  const [reviewCode, setReviewCode] = useState("");
  const [reviewErr, setReviewErr] = useState<string | null>(null);

  // 로그인이 실패해 돌아왔으면 그 이유를 남깁니다(안내만 하는 값 포함).
  useEffect(() => {
    if (props.error && /^[a-z][a-z0-9_-]{0,39}$/.test(props.error)) {
      track({ name: "login_fail", props: { provider: "kakao", reason: props.error } });
    }
  }, [props.error]);

  // 카카오톡 인앱 브라우저면 자동 로그인을 한 번 시도합니다.
  useEffect(() => {
    if (!IS_APP && shouldTryAutoLogin(navigator.userAgent, window.location.search)) {
      window.location.href = api.auth.kakaoStartUrl({ next: props.next, auto: true });
    }
  }, [props.next]);

  const devLogin = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.auth.devLogin({ name, mode: IS_APP ? "token" : "cookie" });
      if (r.sessionToken) await saveSessionToken(r.sessionToken);
      props.onLogin();
      navigate(props.next, { replace: true });
    } catch (e) {
      setErr(errorText(e));
    }
  };

  const reviewLogin = async (e: FormEvent) => {
    e.preventDefault();
    setReviewErr(null);
    try {
      const r = await api.auth.reviewLogin({ code: reviewCode, mode: IS_APP ? "token" : "cookie" });
      if (r.sessionToken) await saveSessionToken(r.sessionToken);
      props.onLogin();
      navigate(props.next, { replace: true });
    } catch (e) {
      setReviewErr(errorText(e));
    }
  };

  return (
    <Page className="flex min-h-dvh flex-col justify-center">
      <div className="text-center">
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: 심사자에게만 알려 주는 숨은 입구라 키보드 입구는 두지 않음 */}
        <div
          className="select-none text-6xl"
          aria-hidden
          data-testid="login-logo"
          onClick={() => setTaps((n) => n + 1)}
        >
          🧺
        </div>
        <h1 className="mt-3 text-4xl">Ourkit</h1>
        <p className="mt-2 text-muted">우리끼리 쓰는 작은 앱, 템플릿으로 뚝딱</p>
      </div>
      <div className="mt-10 space-y-3">
        {props.error === "auto_login_failed" && (
          <p className="text-center text-sm text-muted">
            카카오 계정으로 처음 시작하려면 동의가 필요해요.
          </p>
        )}
        {props.error === "account_deleted" && (
          <p className="text-center text-sm text-muted">
            탈퇴했어요. 그동안 함께해 주셔서 고마워요.
          </p>
        )}
        {props.error && !QUIET_ERRORS.has(props.error) && (
          <ErrorNote>로그인하지 못했어요. 다시 시도해 주세요.</ErrorNote>
        )}
        <label className="flex items-center justify-center gap-2 py-1 text-sm">
          <input
            type="checkbox"
            className="size-5 accent-accent"
            checked={age14}
            onChange={(e) => {
              setAge14(e.target.checked);
              setAgeConfirmed(e.target.checked);
            }}
          />
          만 14세 이상이에요
        </label>
        {!age14 ? (
          <>
            <Button size="lg" className={KAKAO_BUTTON} disabled>
              카카오로 시작하기
            </Button>
            <p className="text-center text-xs text-muted">
              Ourkit 은 만 14세 이상만 가입할 수 있어요. 받은 링크는 로그인 없이 열 수 있어요.
            </p>
          </>
        ) : IS_APP ? (
          <Button
            size="lg"
            className={KAKAO_BUTTON}
            onClick={() => {
              track({ name: "login_start", props: { provider: "kakao" } });
              void startAppLogin(props.next).catch((e) => setErr(errorText(e)));
            }}
          >
            카카오로 시작하기
          </Button>
        ) : (
          <Button asChild size="lg" className={KAKAO_BUTTON}>
            <a
              href={api.auth.kakaoStartUrl({ next: props.next })}
              onClick={() => track({ name: "login_start", props: { provider: "kakao" } })}
            >
              카카오로 시작하기
            </a>
          </Button>
        )}
        {!DEV_LOGIN && err && <ErrorNote>{err}</ErrorNote>}
        {DEV_LOGIN && (
          <form onSubmit={devLogin} className="rounded-lg border border-dashed border-line p-3">
            <p className="mb-2 text-xs text-muted">개발용 로그인 (같은 이름이면 같은 사용자)</p>
            <div className="flex gap-2">
              <Input
                aria-label="개발용 이름"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="이름"
              />
              <Button type="submit" variant="secondary">
                로그인
              </Button>
            </div>
            {err && <ErrorNote>{err}</ErrorNote>}
          </form>
        )}
      </div>
      {taps >= 5 && (
        <form
          onSubmit={reviewLogin}
          className="mt-6 rounded-lg border border-dashed border-line p-3"
        >
          <p className="mb-2 text-xs text-muted">스토어 심사용 로그인</p>
          <div className="flex gap-2">
            <Input
              aria-label="심사용 코드"
              value={reviewCode}
              onChange={(e) => setReviewCode(e.target.value)}
              placeholder="코드"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            <Button type="submit" variant="secondary">
              로그인
            </Button>
          </div>
          {reviewErr && <ErrorNote>{reviewErr}</ErrorNote>}
        </form>
      )}
      <p className="mt-8 text-center text-xs text-muted">
        로그인하면{" "}
        <Link to="/privacy" className="underline">
          개인정보처리방침
        </Link>
        에 동의하는 것으로 봐요.
      </p>
    </Page>
  );
}
