import { native } from "./native";

/**
 * 앱의 로그인 토큰·링크 참여자 토큰. 웹은 httpOnly 쿠키라 여기를 쓰지 않습니다.
 * 기기의 안전한 저장소에 두고, 로그인 토큰은 읽은 뒤 메모리에도 둡니다(요청마다 저장소를 읽지 않게).
 */
const SESSION_KEY = "session";
/** 로그인 상태가 바뀌었을 때(앱 로그인 복귀 등) 화면이 내 정보를 다시 읽게 하는 이벤트 */
export const SESSION_EVENT = "ourkit:session";

let cached: string | null | undefined;

export async function sessionToken(): Promise<string | null> {
  if (cached === undefined) cached = (await native()?.secure.get(SESSION_KEY)) ?? null;
  return cached;
}

export async function saveSessionToken(token: string | null): Promise<void> {
  cached = token;
  const n = native();
  if (!n) return;
  if (token) await n.secure.set(SESSION_KEY, token);
  else await n.secure.remove(SESSION_KEY);
}

/** 링크마다 따로 받은 참여자 토큰을 헤더로 보냅니다(앱 화면에서는 참여자 쿠키를 서버가 보지 않음). */
export function participantHeader(linkToken: string) {
  const key = `p.${linkToken}`;
  return {
    kind: "header" as const,
    getToken: async () => (await native()?.secure.get(key)) ?? null,
    setToken: async (token: string) => {
      await native()?.secure.set(key, token);
    },
  };
}
