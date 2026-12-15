import {
  FEEDBACK_KIND_LABEL,
  FEEDBACK_PICKABLE_KINDS,
  FEEDBACK_TEXT_MAX,
  type FeedbackKind,
  type SpaceKind,
  type TemplateSummary,
} from "@ourkit/schema";
import { CheckCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { CLIENT } from "../lib/track";
import { type FeedbackVia, Link } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Label, Textarea } from "../ui/input";
import { ErrorNote, Page, TopBar } from "../ui/page";
import { storeItemUrl } from "./store";
import { templateTint } from "./store-parts";

const KINDS = FEEDBACK_PICKABLE_KINDS;

const PLACEHOLDER: Record<FeedbackKind, string> = {
  template: "어떤 템플릿이 있으면 좋겠어요?\n예: 친구들과 여행 경비 나누기",
  idea: "어떤 기능이 있으면 좋겠어요?",
  bad: "어디서 무엇이 불편했나요?",
  good: "어떤 점이 좋았나요?",
  fix: "어디를 어떻게 바꾸면 좋을까요?\n예: 질문을 10개까지 넣고 싶어요",
};

/** 다 보내면 돌아갈 곳 */
function backOf(props: {
  spaceId: string | null;
  templateId: string | null;
  via: FeedbackVia | null;
}) {
  if (props.templateId && props.via === "store")
    return storeItemUrl(props.templateId, props.spaceId);
  if (props.via === "app") return props.spaceId ? `/s/${props.spaceId}` : "/";
  return props.spaceId ? `/s/${props.spaceId}/new` : "/me";
}

/**
 * 의견 보내기·템플릿 요청(4+1). 템플릿 목록 맨 아래(원하는 템플릿)와 내 정보에서 들어옵니다.
 * 템플릿 목록에서 오면 그 공간 종류를 함께 보내고, 다 보내면 온 곳으로 돌아갑니다.
 * 앱 메뉴·스토어 앱 소개의 '템플릿 고쳐 주세요'로 오면 그 템플릿이 정해진 채(종류 고르기 없이) 보냅니다.
 */
export function FeedbackScreen(props: {
  kind: FeedbackKind | null;
  spaceId: string | null;
  templateId: string | null;
  via: FeedbackVia | null;
}) {
  const fixing = props.kind === "fix" && props.templateId !== null;
  const [kind, setKind] = useState<FeedbackKind>(
    props.kind && (fixing || props.kind !== "fix") ? props.kind : "idea",
  );
  const [tpl, setTpl] = useState<TemplateSummary | null>(null);
  const [text, setText] = useState("");
  const [spaceKind, setSpaceKind] = useState<SpaceKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const back = backOf(props);

  useEffect(() => {
    if (!fixing || !props.templateId) return;
    api.templates
      .get(props.templateId)
      .then(setTpl)
      .catch(() => {});
  }, [fixing, props.templateId]);

  useEffect(() => {
    if (!props.spaceId) return;
    api.spaces
      .get(props.spaceId)
      .then((s) => setSpaceKind(s.kind))
      .catch(() => {});
  }, [props.spaceId]);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api.feedback.send({
        kind,
        text: text.trim(),
        ...(spaceKind && { spaceKind }),
        ...(fixing && props.templateId && { templateId: props.templateId }),
        from: fixing && props.via ? props.via : props.spaceId ? "templates" : "account",
        ...CLIENT,
      });
      setSent(true);
      setText("");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Page>
      <TopBar back={back} title={fixing ? "템플릿 고쳐 주세요" : "의견 보내기"} />
      {sent ? (
        <Card className="space-y-3 text-center">
          <CheckCircle size={40} weight="fill" className="mx-auto text-emerald-600" />
          <p className="font-semibold">보냈어요. 고마워요!</p>
          <p className="text-sm text-muted">꼼꼼히 읽을게요. 답을 드리면 홈에서 알려 드려요.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => setSent(false)}>
              하나 더 보내기
            </Button>
            <Button asChild>
              <Link to={back}>돌아가기</Link>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          {fixing ? (
            <FixTarget template={tpl} />
          ) : (
            <fieldset className="grid grid-cols-2 gap-2">
              <legend className="sr-only">무엇을 보낼까요?</legend>
              {KINDS.map((k) => (
                <label
                  key={k}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-[15px] font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
                    k === kind
                      ? "border-accent bg-accent/10"
                      : "border-line bg-surface hover:bg-bg",
                  )}
                >
                  <input
                    type="radio"
                    name="feedback-kind"
                    className="sr-only"
                    value={k}
                    checked={k === kind}
                    onChange={() => setKind(k)}
                  />
                  {FEEDBACK_KIND_LABEL[k]}
                </label>
              ))}
            </fieldset>
          )}
          <div>
            <Label htmlFor="feedback-text" className="sr-only">
              보낼 글
            </Label>
            <Textarea
              id="feedback-text"
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, FEEDBACK_TEXT_MAX))}
              placeholder={PLACEHOLDER[kind]}
              rows={5}
              autoGrow
            />
            <p className="mt-1 flex gap-2 text-xs text-muted">
              <span className="flex-1">
                {fixing
                  ? "운영자가 읽고 템플릿에 넣을지 살펴봐요. 답은 홈에서 알려 드려요."
                  : "Ourkit 운영자가 읽고, 답을 드리면 홈에서 알려 드려요."}
              </span>
              <span className="shrink-0">
                {text.length}/{FEEDBACK_TEXT_MAX}
              </span>
            </p>
          </div>
          {err && <ErrorNote>{err}</ErrorNote>}
          <Button size="lg" className="w-full" disabled={!text.trim() || busy} onClick={send}>
            {busy ? "보내는 중…" : "보내기"}
          </Button>
        </div>
      )}
    </Page>
  );
}

/** 고쳐 달라는 템플릿(불러오는 동안은 자리만) */
function FixTarget(props: { template: TemplateSummary | null }) {
  const t = props.template;
  return (
    <div
      aria-label="고칠 템플릿"
      className="flex items-center gap-3 rounded-[20px] border border-line bg-surface p-3"
    >
      <span
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl"
        style={{ background: t ? templateTint(t) : "rgb(0 0 0 / 0.05)" }}
        aria-hidden
      >
        {t?.emoji ?? ""}
      </span>
      <div className="min-w-0">
        <p className="text-xs text-muted">고칠 템플릿</p>
        <p className="truncate font-semibold">{t?.name ?? "불러오는 중…"}</p>
      </div>
    </div>
  );
}
