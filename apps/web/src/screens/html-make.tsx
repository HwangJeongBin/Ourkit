import { APP_TITLE_MAX } from "@ourkit/schema";
import { ArrowSquareOut, Copy, Eye } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { CheckList, HtmlSourceField } from "../engines/html/code-input";
import {
  AI_IDEA_MAX,
  AI_LINKS,
  buildPrompt,
  checkHtml,
  cleanPasted,
  guessTitle,
} from "../engines/html/make";
import { PreviewSheet } from "../engines/html/preview";
import { cn } from "../lib/cn";
import { errorText } from "../lib/errors";
import { copyText } from "../lib/share";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Input, Label, Textarea } from "../ui/input";
import { BottomBar, ErrorNote, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";

interface Draft {
  idea: string;
  code: string;
  title: string;
}

/** AI 앱을 열었다 돌아오는 사이 휴대폰이 탭을 새로 불러와도 적은 내용이 남도록(이 탭에만) */
function loadDraft(key: string): Draft {
  try {
    const v = JSON.parse(sessionStorage.getItem(key) ?? "null") as Partial<Draft> | null;
    return { idea: v?.idea ?? "", code: v?.code ?? "", title: v?.title ?? "" };
  } catch {
    return { idea: "", code: "", title: "" };
  }
}

/**
 * AI로 만들기(설계 2장): 한 줄 설명 → 프롬프트 복사 → AI 열기 → 코드 붙여 넣기 또는 .html 파일에서 불러오기
 * → 올리기 전 검사 → 미리보기 → 공간에 올리기. 올리기 전에는 서버에 아무것도 보내지 않습니다.
 */
export function HtmlMakeScreen(props: { spaceId: string; myName: string }) {
  const toast = useToast();
  const storeKey = `ourkit:ai-draft:${props.spaceId}`;
  const [draft, setDraft] = useState<Draft>(() => loadDraft(storeKey));
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  useEffect(() => {
    try {
      sessionStorage.setItem(storeKey, JSON.stringify(draft));
    } catch {
      // 저장 공간이 없거나 막혀 있어도 화면은 그대로 씁니다.
    }
  }, [draft, storeKey]);

  const source = useMemo(() => cleanPasted(draft.code), [draft.code]);
  const check = useMemo(() => (source ? checkHtml(source) : null), [source]);
  // 제목을 직접 적지 않았으면 HTML 의 <title> 이나 한 줄 설명을 씁니다.
  const title = (draft.title || guessTitle(source) || draft.idea.slice(0, APP_TITLE_MAX)).trim();
  const canUpload = !!check?.ok && title.length > 0 && !busy;

  const copyPrompt = async () => {
    const ok = await copyText(buildPrompt(draft.idea));
    toast(ok ? "프롬프트를 복사했어요. AI에게 붙여 넣어 주세요" : "복사하지 못했어요");
  };

  const upload = async () => {
    if (busy) return;
    // 버튼을 꺼 두기만 하면 왜 안 되는지 모름: 무엇을 하면 되는지 있는 곳으로 데려갑니다.
    if (!check) {
      toast("AI가 준 코드를 먼저 붙여 넣어 주세요");
      document.getElementById("ai-code")?.focus();
      return;
    }
    if (!check.ok) {
      toast("아직 올릴 수 없어요. 안내대로 코드를 고쳐 주세요");
      document
        .querySelector('[aria-label="이렇게 고쳐요"]')
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (!canUpload) {
      toast("앱 이름을 적어 주세요");
      document.getElementById("ai-title")?.focus();
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const app = await api.apps.create(props.spaceId, { engine: "html", title, html: source });
      try {
        sessionStorage.removeItem(storeKey);
      } catch {}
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
      <TopBar back={`/s/${props.spaceId}/new`} title="AI로 만들기" />
      <p className="text-[15px] text-muted">
        ChatGPT나 Claude 같은 AI에게 앱을 만들어 달라고 하고, 받은 코드를 올려요.
      </p>

      <Card className="mt-4 space-y-3">
        <h2 className="font-semibold">① AI에게 부탁하기</h2>
        <div>
          <Label htmlFor="ai-idea">어떤 앱을 만들까요? (선택)</Label>
          <Textarea
            id="ai-idea"
            value={draft.idea}
            maxLength={AI_IDEA_MAX}
            onChange={(e) => set({ idea: e.target.value })}
            placeholder="예: 우리 가족 저녁 메뉴 투표 앱"
            rows={2}
            autoGrow
            className="min-h-0"
          />
        </div>
        <Button className="w-full" onClick={copyPrompt}>
          <Copy size={18} /> 프롬프트 복사
        </Button>
        <div className="grid grid-cols-2 gap-2">
          {AI_LINKS.map((l) => (
            <Button key={l.name} variant="secondary" asChild>
              <a href={l.url} target="_blank" rel="noopener noreferrer">
                {l.name} 열기 <ArrowSquareOut size={16} />
              </a>
            </Button>
          ))}
        </div>
        <p className="text-sm text-muted">
          AI 대화창에 프롬프트를 붙여 넣으면 코드 한 덩어리를 줘요. 그 코드를 복사해 오세요.
        </p>
      </Card>

      <Card className="mt-3 space-y-3">
        <h2 className="font-semibold">② 받은 코드 넣기</h2>
        <HtmlSourceField
          id="ai-code"
          value={draft.code}
          onChange={(code) => {
            setErr(null);
            set({ code });
          }}
          onError={setErr}
        />
        {check && <CheckList check={check} source={source} />}
      </Card>

      {check?.ok && (
        <Card className="mt-3 space-y-3">
          <h2 className="font-semibold">③ 이름 정하고 올리기</h2>
          <div>
            <Label htmlFor="ai-title">앱 이름</Label>
            <Input
              id="ai-title"
              value={draft.title}
              maxLength={APP_TITLE_MAX}
              placeholder={title || "앱 이름"}
              onChange={(e) => set({ title: e.target.value })}
            />
          </div>
          <Button variant="secondary" className="w-full" onClick={() => setPreview(true)}>
            <Eye size={18} /> 미리보기
          </Button>
        </Card>
      )}

      {err && (
        <div className="mt-3">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}

      {!preview && (
        <BottomBar>
          <Button
            size="lg"
            onClick={upload}
            disabled={busy}
            className={cn(!canUpload && "opacity-60")}
          >
            공간에 올리기
          </Button>
        </BottomBar>
      )}

      {preview && check?.html != null && (
        <PreviewSheet
          html={check.html}
          secrets={check.secrets}
          title={title || "미리보기"}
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
