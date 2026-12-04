import type { AppRecord } from "@ourkit/schema";

export interface ChecklistItem {
  text: string;
  done: boolean;
  checkedBy: string | null;
}

export const itemOf = (r: AppRecord): ChecklistItem => ({
  text: String(r.data.text ?? ""),
  done: r.data.done === true,
  checkedBy: typeof r.data.checkedBy === "string" ? r.data.checkedBy : null,
});

/** 안 한 항목은 위(추가한 순서), 한 항목은 아래(체크한 순서) */
export function splitItems(records: readonly AppRecord[]) {
  const open = records.filter((r) => !itemOf(r).done);
  const done = records
    .filter((r) => itemOf(r).done)
    .sort((a, b) => String(a.data.checkedAt ?? "").localeCompare(String(b.data.checkedAt ?? "")));
  return { open, done };
}
