import {
  APP_TITLE_MAX,
  TEMPLATE_CATEGORY_LABEL,
  type Template,
  templateLinkShareable,
} from "@ourkit/schema";
import { Eye } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "../api";
import { PreviewSheet } from "../engines/html/preview";
import { errorText } from "../lib/errors";
import { track } from "../lib/track";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input, Label } from "../ui/input";
import { BottomBar, ErrorNote, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

/**
 * 기본 HTML 템플릿(2-7): 소개 → 미리보기 → 이름 정하고 공간에 올리기.
 * 코드는 서버가 자기 것을 쓰므로 여기서는 templateId 와 제목·테마만 보냅니다.
 * 날짜·주인공 같은 설정은 올린 뒤 앱 안 ⚙️ 화면에서 만든 사람·편집자가 정합니다.
 */
export function HtmlTemplateScreen(props: { spaceId: string; template: Template; myName: string }) {
  const tpl = props.template;
  const toast = useToast();
  const [title, setTitle] = useState(tpl.title);
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const name = title.trim();
  const canUpload = name.length > 0 && !busy;

  const upload = async () => {
    if (!canUpload) return;
    setBusy(true);
    setErr(null);
    try {
      const app = await api.apps.create(props.spaceId, {
        engine: "html",
        templateId: tpl.id,
        title: name,
        config: { theme: tpl.theme },
      });
      track({ name: "tpl_create", props: {} }, { template: tpl.id });
      toast("공간에 올렸어요");
      navigate(`/a/${app.id}`, { replace: true });
    } catch (e) {
      setPreview(false);
      setErr(errorText(e));
      setBusy(false);
    }
  };

  return (
    <Page>
      <TopBar back={`/s/${props.spaceId}/new`} title={tpl.name} />
      <Card className="flex items-center gap-3">
        <span className="text-5xl" aria-hidden>
          {tpl.emoji}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="font-semibold">{tpl.name}</span>
            <span className="rounded-full bg-ink/5 px-2 py-0.5 text-xs text-muted">
              {TEMPLATE_CATEGORY_LABEL[tpl.category]}
            </span>
          </span>
          <span className="mt-0.5 block text-sm text-muted">{tpl.description}</span>
        </span>
      </Card>

      <Card className="mt-3 space-y-2 text-[15px]">
        <h2 className="font-semibold">이렇게 써요</h2>
        <ul className="list-disc space-y-1 pl-5 text-muted">
          <li>공간에 올리면 멤버 모두 바로 같이 쓸 수 있어요.</li>
          <li>날짜·주인공 같은 설정이 있는 앱은 올린 뒤 앱 오른쪽 위 ⚙️에서 정해요.</li>
          <li>
            {templateLinkShareable(tpl)
              ? "링크로 다른 사람도 부르려면 올린 뒤 공유 화면에서 켜요. 공개 공간은 처음부터 켜져 있어요."
              : "기록은 이 공간 멤버끼리만 보여요. 링크로는 공유하지 않아요."}
          </li>
        </ul>
      </Card>

      <Card className="mt-3 space-y-3">
        <div>
          <Label htmlFor="tpl-title">앱 이름</Label>
          <Input
            id="tpl-title"
            value={title}
            maxLength={APP_TITLE_MAX}
            placeholder={tpl.title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => setPreview(true)}
          disabled={!tpl.html}
        >
          <Eye size={18} /> 미리보기
        </Button>
      </Card>

      {err && (
        <div className="mt-3">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}

      {!preview && (
        <BottomBar>
          <Button size="lg" onClick={upload} disabled={!canUpload}>
            공간에 올리기
          </Button>
        </BottomBar>
      )}

      {preview && tpl.html && (
        <PreviewSheet
          html={tpl.html}
          secrets={null}
          title={name || tpl.title}
          me={props.myName}
          onClose={() => setPreview(false)}
        >
          <Button size="lg" onClick={upload} disabled={!canUpload}>
            공간에 올리기
          </Button>
        </PreviewSheet>
      )}
    </Page>
  );
}
