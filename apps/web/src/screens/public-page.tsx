import type { PublicPage } from "@ourkit/schema";
import { CaretRight } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText, isNotFound } from "../lib/errors";
import { Link } from "../router";
import { Card } from "../ui/card";
import { Loading, Page } from "../ui/page";
import { MakeYourOwn } from "./link";

/** 참여 주소(/l/…)의 경로만. 앱 화면은 웹과 출처가 달라 절대 주소 대신 경로로 엽니다. */
const pathOf = (url: string) => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/** 공개 공간 대표 페이지(/p/…). 로그인 없이 그 공간의 열린 링크 앱을 모아 봅니다. */
export function PublicPageScreen(props: { token: string }) {
  const [page, setPage] = useState<PublicPage | null>(null);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    api.publicPage(props.token).then(setPage).catch(setErr);
  }, [props.token]);

  if (!page) {
    if (!err) return <Loading />;
    return (
      <Page className="flex min-h-dvh flex-col justify-center text-center">
        <div className="text-5xl" aria-hidden>
          🔒
        </div>
        <h1 className="mt-3 text-2xl">
          {isNotFound(err) ? "이 페이지는 열 수 없어요" : "잠시 문제가 생겼어요"}
        </h1>
        <p className="mt-2 text-[15px] text-muted">
          {isNotFound(err)
            ? "페이지가 꺼졌거나 새 주소로 바뀌었을 수 있어요. 보내 준 사람에게 다시 물어봐 주세요."
            : errorText(err)}
        </p>
        <MakeYourOwn />
      </Page>
    );
  }
  return (
    <Page className="pt-10">
      <h1 className="text-center text-2xl">{page.spaceName}</h1>
      <p className="mt-1 text-center text-[15px] text-muted">
        로그인 없이 링크로 누구나 참여할 수 있어요.
      </p>
      {page.apps.length === 0 ? (
        <Card className="mt-6 text-center text-[15px] text-muted">아직 열린 앱이 없어요.</Card>
      ) : (
        <ul className="mt-6 space-y-2">
          {page.apps.map((a) => (
            <li key={a.url}>
              <Link to={pathOf(a.url)} className="block">
                <Card className="flex items-center gap-3 hover:bg-bg">
                  <span aria-hidden className="text-3xl">
                    {a.emoji}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{a.title}</span>
                    <span className="line-clamp-2 text-sm text-muted">{a.description}</span>
                  </span>
                  <CaretRight size={18} className="shrink-0 text-muted" />
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <MakeYourOwn />
    </Page>
  );
}
