import { PARTICIPANT_COOKIE, PARTICIPANT_HEADER } from "@ourkit/schema";
import { expect } from "vitest";
import { type Agent, type AuthMode, type TestApp, WEB, call, cookieFrom } from "./helpers";

export async function newSpace(t: TestApp, owner: Agent, name = "우리 둘") {
  const r = await call(t, owner, "POST", "/v1/spaces", { name });
  expect(r.status).toBe(201);
  return r.body.id as string;
}

/** owner 의 공간에 who 를 초대해 합류시킵니다. */
export async function addMember(t: TestApp, owner: Agent, spaceId: string, who: Agent) {
  const inv = await call(t, owner, "POST", `/v1/spaces/${spaceId}/invites`, {});
  expect(inv.status).toBe(201);
  const r = await call(t, who, "POST", `/v1/invites/${inv.body.token}/accept`, {});
  expect(r.status).toBe(200);
}

export const QUIZ = {
  config: {
    questions: [
      { text: "내가 좋아하는 색은?", choices: ["빨강", "파랑", "초록"] },
      { text: "내 고향은?", choices: ["서울", "부산"] },
    ],
  },
  privateConfig: { answers: [1, 0] },
};

/** 테스트용 질문·답변 설정. 기존 테스트가 쓰는 질문 id(q1, q)를 담습니다. */
export const QNA = {
  intro: "답해 주세요",
  questions: [
    { id: "q1", text: "첫 질문" },
    { id: "q", text: "둘째 질문" },
  ],
};

export async function newApp(
  t: TestApp,
  who: Agent,
  spaceId: string,
  engine: "qna" | "checklist" | "quiz" | "message" = "qna",
  extra: Record<string, unknown> = {},
) {
  const body =
    engine === "quiz"
      ? { engine, title: "퀴즈", ...QUIZ, ...extra }
      : engine === "qna"
        ? { engine, title: `${engine} 앱`, config: QNA, ...extra }
        : { engine, title: `${engine} 앱`, ...extra };
  const r = await call(t, who, "POST", `/v1/spaces/${spaceId}/apps`, body);
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return r.body.id as string;
}

export async function openLink(
  t: TestApp,
  creator: Agent,
  appId: string,
  settings: Record<string, unknown> = {},
) {
  const r = await call(t, creator, "PUT", `/v1/apps/${appId}/link`, { enabled: true, ...settings });
  expect(r.status, JSON.stringify(r.body)).toBe(200);
  return r.body.token as string;
}

/** 링크 참여자. cookie 모드는 웹 브라우저(쿠키), bearer 모드는 앱·WebView(헤더)처럼 보냅니다. */
export interface Guest {
  headers: Record<string, string>;
  secret: string;
  name: string;
}

export function guestHeaders(mode: AuthMode, secret: string): Record<string, string> {
  return mode === "cookie"
    ? { cookie: `${PARTICIPANT_COOKIE}=${secret}`, origin: WEB }
    : { [PARTICIPANT_HEADER]: secret };
}

export async function joinLink(
  t: TestApp,
  mode: AuthMode,
  token: string,
  nickname?: string,
  extra: Record<string, string> = {},
): Promise<Guest> {
  const first: Record<string, string> =
    mode === "cookie" ? { origin: WEB } : { [PARTICIPANT_HEADER]: "new" };
  const r = await call(t, null, "POST", `/v1/l/${token}/join`, nickname ? { nickname } : {}, {
    ...first,
    ...extra,
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const secret = r.body.participantToken as string;
  if (mode === "cookie") {
    expect(cookieFrom(r.res, PARTICIPANT_COOKIE)).toBe(secret);
    expect(r.res.headers.getSetCookie().join(";")).toContain(`Path=/v1/l/${token}`);
  }
  return { headers: guestHeaders(mode, secret), secret, name: r.body.name };
}

/** 링크 참여자로 요청 */
export function gcall(
  t: TestApp,
  g: Guest | Record<string, string>,
  method: string,
  path: string,
  body?: unknown,
) {
  const headers = "headers" in g ? (g.headers as Record<string, string>) : g;
  return call(t, null, method, path, body, headers);
}
