import type { AgeGroup } from "@ourkit/schema";
import { createContext, useContext } from "react";

/**
 * 로그인한 사람의 나이 구간(결정 2026-12-14). 생년월일을 넣은 뒤에만 화면이 열리므로 보통 teen/adult 입니다.
 * 로그인 없이 보는 화면에서는 unknown(성인 기능을 보여 주지 않음).
 */
export const AgeGroupContext = createContext<AgeGroup>("unknown");

export function useAgeGroup(): AgeGroup {
  return useContext(AgeGroupContext);
}
