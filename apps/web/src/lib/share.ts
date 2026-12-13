import { native } from "./native";

/** 클립보드 복사. 지원하지 않거나 거부되면 false. 앱에서는 기기 클립보드에 바로 씁니다. */
export async function copyText(text: string): Promise<boolean> {
  try {
    const n = native();
    if (n) await n.clipboard.write(text);
    else await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * 클립보드 글 읽기(붙여 넣기 버튼). 읽지 못하면(권한 거부·지원 안 함) null, 비었으면 "".
 * 앱 웹뷰는 navigator.clipboard.readText 를 막아서 앱에서는 기기 클립보드를 직접 읽습니다.
 */
export async function readClipboard(): Promise<string | null> {
  try {
    const n = native();
    if (n) return await n.clipboard.read();
    return await navigator.clipboard.readText();
  } catch {
    return null;
  }
}

/** 이 브라우저가 휴대폰 공유 시트를 열 수 있는지(카카오톡 안드로이드 인앱 브라우저 등은 false, 앱은 true) */
export function canNativeShare(): boolean {
  if (native()) return true;
  return typeof navigator !== "undefined" && typeof navigator.share === "function";
}

/**
 * 휴대폰 공유 시트(카카오톡·인스타그램·문자 등 설치된 앱 목록).
 * - shared: 공유 시트를 열었음(사용자가 그냥 닫은 경우 포함)
 * - unsupported: 이 브라우저에 공유 시트가 없음(PC 일부, 카카오톡·인스타 안드로이드 인앱 브라우저 등)
 * - failed: 열지 못함(사용자 동작 직후가 아니라서 막힌 경우 등)
 */
export async function shareUrl(
  url: string,
  title: string,
): Promise<"shared" | "unsupported" | "failed"> {
  if (!canNativeShare()) return "unsupported";
  const n = native();
  if (n) return (await n.share(url, title)) ? "shared" : "failed";
  try {
    await navigator.share({ url, title });
    return "shared";
  } catch (e) {
    return e instanceof DOMException && e.name === "AbortError" ? "shared" : "failed";
  }
}

/** 공유 시트를 열고, 못 열면 복사로 대신합니다. 보여 줄 안내 문구를 돌려줍니다(없으면 null). */
export async function shareOrCopy(url: string, title: string): Promise<string | null> {
  const r = await shareUrl(url, title);
  if (r === "shared") return null;
  if (!(await copyText(url)))
    return "이 브라우저에서는 공유할 수 없어요. 주소를 길게 눌러 복사해 주세요.";
  return r === "unsupported"
    ? "이 브라우저는 공유 창을 열 수 없어 링크를 복사했어요. 메신저에 붙여 넣어 주세요."
    : "링크를 복사했어요";
}
