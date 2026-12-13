import type { AgeGroup } from "./api";

/** 가입할 수 있는 최소 만 나이(개인정보보호법: 만 14세 미만은 보호자 동의가 필요해 받지 않음) */
export const MIN_SIGNUP_AGE = 14;
/** 성인 기능(Claude 링크, AI 바로 만들기)을 쓸 수 있는 만 나이. Claude·Gemini API 약관이 18세 이상 */
export const ADULT_AGE = 18;
/** 생년월일로 받을 수 있는 가장 많은 나이(잘못 넣은 값 거르기) */
export const MAX_AGE = 120;

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 'YYYY-MM-DD' 가 실제 있는 날짜면 [연, 월, 일], 아니면 null */
export function parseBirthDate(s: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return [y, mo, d];
}

/** 한국 시간으로 now 날짜의 만 나이. 날짜가 틀리면 null. 2월 29일생은 평년에 3월 1일에 한 살 먹습니다. */
export function ageOn(birthDate: string, now: Date): number | null {
  const b = parseBirthDate(birthDate);
  if (!b) return null;
  const k = new Date(now.getTime() + KST_OFFSET_MS);
  const y = k.getUTCFullYear();
  const mo = k.getUTCMonth() + 1;
  const d = k.getUTCDate();
  const birthdayPassed = mo > b[1] || (mo === b[1] && d >= b[2]);
  return y - b[0] - (birthdayPassed ? 0 : 1);
}

export function ageGroupOf(birthDate: string | null, now: Date): AgeGroup {
  if (!birthDate) return "unknown";
  const age = ageOn(birthDate, now);
  if (age === null) return "unknown";
  return age >= ADULT_AGE ? "adult" : "teen";
}
