import { SPACE_KIND_LABEL, type SpaceKind } from "@ourkit/schema";
import { Globe, Heart, House, type Icon, UsersThree } from "@phosphor-icons/react";

/** 공간 종류마다 보여 줄 아이콘·설명(설계: docs/space-kinds-design.md). */
export const SPACE_KIND_ICON: Record<SpaceKind, Icon> = {
  couple: Heart,
  friends: UsersThree,
  family: House,
  public: Globe,
};

export const SPACE_KIND_HINT: Record<SpaceKind, string> = {
  couple: "둘이서 쓰는 앱",
  friends: "친구, 동아리, 스터디",
  family: "우리 집 앱",
  public: "링크 하나로 누구나 참여해요 (인스타 스토리·프로필용)",
};

/** 이름 칸 예시 */
export const SPACE_NAME_EXAMPLE: Record<SpaceKind, string> = {
  couple: "우리 둘",
  friends: "동아리",
  family: "우리 집",
  public: "내 질문함",
};

export const SPACE_KIND_OPTIONS = (Object.keys(SPACE_KIND_LABEL) as SpaceKind[]).map((k) => ({
  value: k,
  label: SPACE_KIND_LABEL[k],
  hint: SPACE_KIND_HINT[k],
}));

export function SpaceKindIcon(props: { kind: SpaceKind; size?: number }) {
  const I = SPACE_KIND_ICON[props.kind];
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent/15 text-accent">
      <I size={props.size ?? 22} weight="fill" />
    </span>
  );
}
