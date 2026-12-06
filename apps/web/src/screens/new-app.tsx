import type { Template } from "@ourkit/schema";
import { useEffect, useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { EditorScreen } from "./editor";
import { HtmlTemplateScreen } from "./html-template";

/** 템플릿으로 새 앱 만들기: HTML 템플릿은 소개·미리보기 화면, 나머지는 편집 화면으로 보냅니다. */
export function NewAppScreen(props: { spaceId: string; templateId: string; myName: string }) {
  const [tpl, setTpl] = useState<Template | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.templates
      .get(props.templateId)
      .then(setTpl)
      .catch((e) => setErr(errorText(e)));
  }, [props.templateId]);

  if (err) {
    return (
      <Page>
        <TopBar back={`/s/${props.spaceId}/new`} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!tpl) return <Loading />;
  if (tpl.engine === "html") {
    return <HtmlTemplateScreen spaceId={props.spaceId} template={tpl} myName={props.myName} />;
  }
  return (
    <EditorScreen
      target={{ mode: "create", spaceId: props.spaceId, templateId: tpl.id, template: tpl }}
    />
  );
}
