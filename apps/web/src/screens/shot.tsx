import type { Template } from "@ourkit/schema";
import { useEffect, useState } from "react";
import { api } from "../api";
import { HtmlPreview } from "../engines/html/preview";

/** 연결 코드를 불러온 뒤 앱이 첫 화면을 그릴 틈 */
const SETTLE_MS = 600;

/**
 * 스토어 썸네일 찍기용 화면(스토어 2단계): 머리·버튼 없이 앱 첫 화면만 화면 가득.
 * 운영자가 승인하면 서버가 Browser Run 으로 /shot/u-… 를 열어 찍고,
 * 앱이 뜨면 붙는 data-shot-ready 를 기다립니다(apps/api/src/lib/shooter.ts).
 * 저장되지 않는 미리보기 실행 칸이라 기록은 남지 않아요.
 */
export function ShotScreen(props: { templateId: string }) {
  const [tpl, setTpl] = useState<Template | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    api.templates
      .get(props.templateId)
      .then(setTpl)
      .catch(() => setFailed(true));
  }, [props.templateId]);
  useEffect(() => {
    if (!loaded) return;
    const t = window.setTimeout(() => setReady(true), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [loaded]);

  if (failed) return <p className="p-6 text-muted">앱을 찾을 수 없어요.</p>;
  if (!tpl?.html) return null;
  return (
    <div className="fixed inset-0 flex flex-col bg-white" data-shot-ready={ready ? "" : undefined}>
      <HtmlPreview
        html={tpl.html}
        secrets={null}
        title={tpl.title}
        me="나"
        onLoaded={() => setLoaded(true)}
      />
    </div>
  );
}
