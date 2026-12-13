/**
 * 만 14세 이상 확인(결정 2026-12-13): 로그인 화면에서 체크해야 카카오 로그인이 됩니다.
 * 한 번 체크하면 이 기기에서는 다음 로그인 때 체크된 채로 보여 줍니다.
 */
const KEY = "ourkit.age14";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function ageConfirmed(): boolean {
  return storage()?.getItem(KEY) === "1";
}

export function setAgeConfirmed(on: boolean) {
  if (on) storage()?.setItem(KEY, "1");
  else storage()?.removeItem(KEY);
}
