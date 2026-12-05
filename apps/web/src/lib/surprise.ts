const DAY = 24 * 60 * 60 * 1000;

/** 깜짝 숨김 주인공에게 보여 줄 남은 시간 안내(공개 시각까지) */
export function surpriseWaitText(revealAt: string, now: Date = new Date()): string {
  const ms = new Date(revealAt).getTime() - now.getTime();
  if (!(ms > 0)) return "곧 열려요";
  const days = Math.ceil(ms / DAY);
  if (days <= 1) {
    const hours = Math.ceil(ms / (60 * 60 * 1000));
    return hours <= 1 ? "곧 열려요" : `${hours}시간 뒤 열려요`;
  }
  return `${days}일 뒤 열려요`;
}
