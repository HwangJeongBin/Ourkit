import type { SpaceKind } from "@ourkit/schema";

/**
 * 홈 공간 타일·새 공간 창에서 쓰는 종류별 색(시안: 홈 다시 그리기, 2026-12-13).
 * Tailwind 가 클래스를 찾을 수 있게 전체 클래스 이름을 그대로 적습니다.
 */
export const SPACE_KIND_TINT: Record<SpaceKind, { bg: string; fg: string; border: string }> = {
  couple: { bg: "bg-[#FDE8EE]", fg: "text-[#D6336C]", border: "border-[#D6336C]" },
  friends: { bg: "bg-[#FFF0DC]", fg: "text-[#D9480F]", border: "border-[#D9480F]" },
  family: { bg: "bg-[#E6F4EA]", fg: "text-[#2B8A3E]", border: "border-[#2B8A3E]" },
  public: { bg: "bg-[#E7F0FF]", fg: "text-[#1D5FD1]", border: "border-[#1D5FD1]" },
};

/** 새 공간 창의 종류 타일 아래 짧은 말 */
export const SPACE_KIND_SHORT: Record<SpaceKind, string> = {
  couple: "둘이서",
  friends: "동아리, 스터디",
  family: "우리 집",
  public: "링크로 참여",
};

/** 종류를 고르면 보이는 설명 한 줄 */
export const SPACE_KIND_ABOUT: Record<SpaceKind, string> = {
  couple: "둘만 들어올 수 있어요. 초대 링크로 한 명을 불러요.",
  friends: "초대 링크를 받은 친구들이 멤버가 돼요.",
  family: "가족끼리 장보기, 집안일, 기념일을 같이 챙겨요.",
  public: "링크만 있으면 로그인 없이 누구나 참여해요. 인스타 스토리에 좋아요.",
};

/** 이름 추천. 종류를 고르면 첫 번째가 이름 칸에 들어갑니다(직접 적은 이름은 그대로). */
export const SPACE_NAME_SUGGESTIONS: Record<SpaceKind, readonly string[]> = {
  couple: ["우리 둘", "데이트 기록", "우리의 100일"],
  friends: ["동아리", "스터디", "여행 멤버"],
  family: ["우리 집", "할머니네", "가족 여행"],
  public: ["내 질문함", "롤링페이퍼", "이벤트"],
};

/** 이름 칸이 비었거나 추천 이름 그대로면 종류를 바꿀 때 새 종류의 추천으로 바꿔 넣습니다. */
export function nameAfterKindChange(name: string, kind: SpaceKind): string {
  const t = name.trim();
  const suggested = Object.values(SPACE_NAME_SUGGESTIONS).some((xs) => xs.includes(t));
  return t === "" || suggested ? (SPACE_NAME_SUGGESTIONS[kind][0] ?? "") : name;
}
