/**
 * 만 14세 미만 기기 표시(결정 2026-12-14). 생년월일로 만 14세 미만이 나와 계정을 지운 기기에는 표시를 남겨,
 * 다른 생년월일로 바로 다시 넣지 못하게 합니다(생년월일을 아직 안 넣은 계정만 막고, 이미 넣은 계정은 그대로).
 */
const KEY = "ourkit.under14";
/** 예전 '만 14세 이상이에요' 체크 칸 값(2026-12-13~14). 더 쓰지 않아 지웁니다. */
const OLD_KEY = "ourkit.age14";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isUnder14Device(): boolean {
  return storage()?.getItem(KEY) === "1";
}

export function markUnder14Device() {
  storage()?.setItem(KEY, "1");
}

export function forgetOldAgeCheck() {
  storage()?.removeItem(OLD_KEY);
}
