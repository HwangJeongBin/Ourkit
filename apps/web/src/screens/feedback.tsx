import {
  FEEDBACK_KIND_LABEL,
  FEEDBACK_TEXT_MAX,
  FeedbackKind,
  type SpaceKind,
} from "@ourkit/schema";
import { CheckCircle } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { CLIENT } from "../lib/track";
import { Link } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Label, Textarea } from "../ui/input";
import { ErrorNote, Page, TopBar } from "../ui/page";

const KINDS = FeedbackKind.options;

const PLACEHOLDER: Record<FeedbackKind, string> = {
  template: "어떤 템플릿이 있으면 좋겠어요?\n예: 친구들과 여행 경비 나누기",
  idea: "어떤 기능이 있으면 좋겠어요?",
  bad: "어디서 무엇이 불편했나요?",
  good: "어떤 점이 좋았나요?",
};

/**
 * 의견 보내기·템플릿 요청(4+1). 템플릿 목록 맨 아래(원하는 템플릿)와 내 정보에서 들어옵니다.
 * 템플릿 목록에서 오면 그 공간 종류를 함께 보내고, 다 보내면 온 곳으로 돌아갑니다.
 */
export function FeedbackScreen(props: { kind: FeedbackKind | null; spaceId: string | null }) {
  const [kind, setKind] = useState<FeedbackKind>(props.kind ?? "idea");
  const [text, setText] = useState("");
  const [spaceKind, setSpaceKind] = useState<SpaceKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const back = props.spaceId ? `/s/${props.spaceId}/new` : "/me";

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
        from: props.spaceId ? "templates" : "account",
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
      <TopBar back={back} title="의견 보내기" />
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
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="sr-only">무엇을 보낼까요?</legend>
            {KINDS.map((k) => (
              <label
                key={k}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center justify-center rounded-md border px-2 text-[15px] font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
                  k === kind ? "border-accent bg-accent/10" : "border-line bg-surface hover:bg-bg",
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
            <p className="mt-1 flex text-xs text-muted">
              <span className="flex-1">Ourkit 운영자가 읽고, 답을 드리면 홈에서 알려 드려요.</span>
              <span>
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
