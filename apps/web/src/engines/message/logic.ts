import { type AppRecord, MESSAGE_STYLES, type MessageStyle } from "@ourkit/schema";

/** 카드 색: 테마(밤하늘 포함)와 상관없이 같은 파스텔 + 어두운 글자로 읽기 쉽게 */
export const MESSAGE_STYLE_UI: Record<MessageStyle, { label: string; bg: string }> = {
  yellow: { label: "노랑", bg: "#FFF1B8" },
  pink: { label: "분홍", bg: "#FFD9E4" },
  blue: { label: "하늘", bg: "#D6EAFF" },
  green: { label: "초록", bg: "#D6F3DC" },
  purple: { label: "보라", bg: "#E7DDFF" },
};
export const MESSAGE_INK = "#2A2433";

export const styleOf = (v: unknown): MessageStyle =>
  (MESSAGE_STYLES as readonly unknown[]).includes(v) ? (v as MessageStyle) : "yellow";

export const messageOf = (r: AppRecord) => ({
  text: String(r.data.text ?? ""),
  style: styleOf(r.data.style),
});

/** 새 메시지가 위로 */
export const newestFirst = (records: readonly AppRecord[]) =>
  [...records].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
