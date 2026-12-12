import { ChatCircle } from "@phosphor-icons/react";
import { useEffect } from "react";
import { cn } from "../lib/cn";
import { kakaoShare, kakaoShareEnabled, loadKakao } from "../lib/kakao-share";
import { Button } from "./button";
import { useToast } from "./toast";

/** 카카오톡 공유 버튼. 카카오 JavaScript 키가 없으면 그리지 않습니다. */
export function KakaoShareButton(props: { url: string; className?: string; onShare?: () => void }) {
  const toast = useToast();
  const enabled = kakaoShareEnabled();
  useEffect(() => {
    // 누른 순간 바로 열리도록 미리 불러 둠(실패하면 누를 때 다시 시도)
    if (enabled) loadKakao().catch(() => {});
  }, [enabled]);
  if (!enabled) return null;
  return (
    <Button
      variant="kakao"
      className={cn("w-full", props.className)}
      onClick={async () => {
        props.onShare?.();
        if (!(await kakaoShare(props.url)))
          toast("카카오톡 공유를 열지 못했어요. 공유하기나 복사를 써 주세요.");
      }}
    >
      <ChatCircle size={18} weight="fill" /> 카카오톡으로 보내기
    </Button>
  );
}
