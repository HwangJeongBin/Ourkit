/** 클립보드 복사. 지원하지 않거나 거부되면 false */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** 휴대폰 공유 시트. 없으면 false(호출한 쪽에서 복사로 대신) */
export async function shareUrl(url: string, title: string): Promise<boolean> {
  if (typeof navigator.share !== "function") return false;
  try {
    await navigator.share({ url, title });
    return true;
  } catch {
    // 사용자가 닫은 경우도 여기로 옵니다.
    return true;
  }
}
