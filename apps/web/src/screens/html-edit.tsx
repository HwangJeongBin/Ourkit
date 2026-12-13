import {
  APP_TITLE_MAX,
  type AppDetail,
  AppTheme,
  DEFAULT_THEME,
  HtmlSecrets,
  type HtmlVersionList,
  type Me,
  type SpaceMember,
} from "@ourkit/schema";
import { ArrowCounterClockwise, Copy, Eye } from "@phosphor-icons/react";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../api";
import { AppIconPicker } from "../engines/app-icon-picker";
import {
  AiLoginNote,
  CheckList,
  HtmlSourceField,
  UploadWarnDialog,
  scrollToFixGuide,
} from "../engines/html/code-input";
import {
  buildEditPrompt,
  checkHtml,
  checkProblems,
  checkSummary,
  cleanPasted,
} from "../engines/html/make";
import type { RunError } from "../engines/html/messages";
import { PreviewSheet } from "../engines/html/preview";
import { toReportErrors } from "../engines/html/report-error";
import { errorText } from "../lib/errors";
import { copyText } from "../lib/share";
import { CLIENT, track } from "../lib/track";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { Confirm } from "../ui/confirm";
import { Input, Label, Textarea } from "../ui/input";
import { ErrorNote, Loading, Page, TopBar } from "../ui/page";
import { useToast } from "../ui/toast";
import { DeleteAppSection } from "./delete-app";
import { EditorScreen } from "./editor";

/** /a/:id/edit — HTML 앱이면 HTML 앱 고치기, 아니면 템플릿 편집기 */
export function EditAppScreen(props: { appId: string; me: Me }) {
  const [app, setApp] = useState<AppDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api.apps
      .get(props.appId)
      .then(setApp)
      .catch((e) => setErr(errorText(e)));
  }, [props.appId]);
  if (err) {
    return (
      <Page>
        <TopBar back={`/a/${props.appId}`} />
        <ErrorNote>{err}</ErrorNote>
      </Page>
    );
  }
  if (!app) return <Loading />;
  if (app.engine !== "html") {
    return <EditorScreen target={{ mode: "edit", appId: app.id, app }} />;
  }
  if (app.myRole === "member") {
    return (
      <Page>
        <TopBar back={`/a/${app.id}`} />
        <ErrorNote>이 앱을 고칠 권한이 없어요. 만든 사람이나 편집자만 고칠 수 있어요.</ErrorNote>
      </Page>
    );
  }
  return <HtmlEditScreen app={app} me={props.me} />;
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <Card className="mt-3 space-y-3">
      <h2 className="font-semibold">{props.title}</h2>
      {props.children}
    </Card>
  );
}

/** 하나씩만 실행하고, 실패하면 오류를 보여 주는 작은 도우미 */
function useRunner() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = useCallback(
    async (fn: () => Promise<unknown>, done?: string) => {
      setBusy(true);
      setErr(null);
      try {
        await fn();
        if (done) toast(done);
        return true;
      } catch (e) {
        setErr(errorText(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [toast],
  );
  return { busy, err, setErr, run };
}

/**
 * HTML 앱 고치기(만든 사람·편집자): 이름, 새 코드로 바꾸기(덮어쓰기), 버전 되돌리기,
 * 비밀 정답·잠긴 내용 고치기, 깜짝 숨김. 고칠 때마다 앱 버전을 보내 동시 수정 덮어쓰기를 막습니다.
 */
function HtmlEditScreen(props: { app: AppDetail; me: Me }) {
  const [app, setApp] = useState(props.app);
  return (
    <Page>
      <TopBar back={`/a/${app.id}`} title="앱 고치기" />
      <TitleSection app={app} onSaved={setApp} />
      <IconSection app={app} onSaved={setApp} />
      <CodeSection app={app} me={props.me} onSaved={setApp} />
      <SecretsSection app={app} onSaved={setApp} />
      <SurpriseSection app={app} me={props.me} onSaved={setApp} />
      <DeleteAppSection app={app} />
    </Page>
  );
}

function TitleSection(props: { app: AppDetail; onSaved: (a: AppDetail) => void }) {
  const [title, setTitle] = useState(props.app.title);
  const r = useRunner();
  const changed = title.trim() !== props.app.title && title.trim().length > 0;
  return (
    <Section title="이름">
      <div className="flex gap-2">
        <Input
          aria-label="앱 이름"
          value={title}
          maxLength={APP_TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!changed || r.busy}
          onClick={() =>
            r.run(async () => {
              props.onSaved(
                await api.apps.update(props.app.id, {
                  version: props.app.version,
                  title: title.trim(),
                }),
              );
            }, "이름을 바꿨어요")
          }
        >
          저장
        </Button>
      </div>
      {r.err && <ErrorNote>{r.err}</ErrorNote>}
    </Section>
  );
}

/** 아이콘(이모지·색): 공간에서 앱 이름 옆에 보이는 것 */
function IconSection(props: { app: AppDetail; onSaved: (a: AppDetail) => void }) {
  const saved = AppTheme.safeParse(props.app.config.theme).data ?? DEFAULT_THEME;
  const [theme, setTheme] = useState(saved);
  const r = useRunner();
  const changed = theme.emoji !== saved.emoji || theme.preset !== saved.preset;
  return (
    <Section title="아이콘">
      <AppIconPicker value={theme} onChange={setTheme} />
      <Button
        variant="secondary"
        className="w-full"
        disabled={!changed || r.busy}
        onClick={() =>
          r.run(async () => {
            props.onSaved(
              await api.apps.update(props.app.id, {
                version: props.app.version,
                config: { theme },
              }),
            );
          }, "아이콘을 바꿨어요")
        }
      >
        아이콘 저장
      </Button>
      {r.err && <ErrorNote>{r.err}</ErrorNote>}
    </Section>
  );
}

function CodeSection(props: { app: AppDetail; me: Me; onSaved: (a: AppDetail) => void }) {
  const toast = useToast();
  const [note, setNote] = useState("");
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState(false);
  const [versions, setVersions] = useState<HtmlVersionList["versions"] | null>(null);
  const r = useRunner();
  const appId = props.app.id;
  const source = useMemo(() => cleanPasted(code), [code]);
  const check = useMemo(() => (source ? checkHtml(source) : null), [source]);

  /** Ourkit에 이 오류 알리기(이 앱의 id 와 함께) */
  const report = async (where: "check" | "preview", errors: RunError[] = []) => {
    await api.errorReports.send({
      where,
      spaceId: props.app.spaceId,
      appId,
      issues: check ? checkSummary(check).issues : [],
      errors: toReportErrors(errors),
      html: source,
      ...CLIENT,
    });
    track({ name: "error_report", props: { where, ok: true } });
  };

  const loadVersions = useCallback(
    () =>
      api.apps.html
        .versions(appId)
        .then((v) => setVersions(v.versions))
        .catch(() => setVersions([])),
    [appId],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: 앱 버전이 바뀔 때마다 다시 받습니다
  useEffect(() => {
    void loadVersions();
  }, [loadVersions, props.app.version]);

  const copyForAi = () =>
    r.run(async () => {
      const { html } = await api.apps.html.get(appId);
      const ok = await copyText(buildEditPrompt(note, html));
      toast(ok ? "복사했어요. AI에게 붙여 넣고 고친 코드를 받아 오세요" : "복사하지 못했어요");
    });

  /** 고칠 점이 남은 채로 바꾸려 할 때 묻는 창에 보여 줄 문제 */
  const [warn, setWarn] = useState<string[] | null>(null);
  /** force: 고칠 점이 있다고 알린 뒤 "그래도 바꾸기"를 골랐을 때 */
  const upload = (force = false) => {
    const problems = checkProblems(check);
    if (!force && problems.length) {
      setWarn(problems);
      return;
    }
    return r.run(async () => {
      const res = await api.apps.html.upload(appId, { version: props.app.version, html: source });
      props.onSaved(res.app);
      setCode("");
      setPreview(false);
      const hadSecrets = res.answerCount + res.lockedCount > 0;
      toast(
        res.secrets === "kept" && hadSecrets
          ? "새 코드로 바꿨어요. 비밀 블록이 없어 전에 넣은 비밀 정답은 그대로 뒀어요"
          : "새 코드로 바꿨어요",
      );
    });
  };

  return (
    <>
      <Section title="AI에게 고쳐 달라고 하기">
        <div>
          <Label htmlFor="fix-note">고칠 점 (선택)</Label>
          <Input
            id="fix-note"
            value={note}
            maxLength={300}
            placeholder="예: 버튼을 더 크게, 배경을 분홍색으로"
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
        <Button className="w-full" onClick={copyForAi} disabled={r.busy}>
          <Copy size={18} /> 지금 코드와 함께 복사
        </Button>
        <p className="text-sm text-muted">
          복사한 글을 AI에게 붙여 넣으면 고친 코드를 줘요. 아래에 넣어 바꾸면 돼요.
        </p>
        <AiLoginNote compact />
      </Section>

      <Section title="새 코드로 바꾸기">
        <HtmlSourceField id="new-code" value={code} onChange={setCode} onError={r.setErr} />
        {check && <CheckList check={check} source={source} onReport={() => report("check")} />}
        {check?.ok && (
          <div className="flex gap-2">
            <Button variant="secondary" className="flex-1" onClick={() => setPreview(true)}>
              <Eye size={18} /> 미리보기
            </Button>
            <Button className="flex-1" onClick={() => upload()} disabled={r.busy}>
              바꾸기
            </Button>
          </div>
        )}
        {r.err && <ErrorNote>{r.err}</ErrorNote>}
      </Section>

      <Section title="이전 버전으로 되돌리기">
        {versions === null ? (
          <p className="text-sm text-muted">불러오는 중…</p>
        ) : (
          <ul className="divide-y divide-line">
            {versions.map((v, i) => (
              <li key={v.id} className="flex items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1 text-sm">
                  <span className="font-medium">
                    {new Date(v.createdAt).toLocaleString("ko-KR", {
                      month: "numeric",
                      day: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  <span className="text-muted">
                    {" "}
                    · {v.createdBy?.name ?? "알 수 없음"} · {Math.max(1, Math.round(v.size / 1024))}
                    KB
                  </span>
                </span>
                {v.current ? (
                  <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent">
                    지금 버전
                  </span>
                ) : (
                  <Confirm
                    trigger={
                      <Button variant="secondary" size="sm" disabled={r.busy}>
                        <ArrowCounterClockwise size={16} /> 되돌리기
                      </Button>
                    }
                    title="이 버전으로 되돌릴까요?"
                    description="그 버전의 코드와 비밀 정답으로 돌아가요. 지금 버전도 목록에 남아요."
                    confirmLabel="되돌리기"
                    onConfirm={() =>
                      r.run(
                        async () => {
                          props.onSaved(
                            await api.apps.html.restore(appId, v.id, {
                              version: props.app.version,
                            }),
                          );
                        },
                        `${i === 1 ? "바로 전" : "이전"} 버전으로 되돌렸어요`,
                      )
                    }
                  />
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted">지금 버전과 직전 3개 버전까지 남아요.</p>
      </Section>

      {preview && check?.html != null && (
        <PreviewSheet
          html={check.html}
          secrets={check.secrets}
          title={props.app.title}
          me={props.me.displayName}
          onClose={() => setPreview(false)}
          onReport={(errors) => report("preview", errors)}
        >
          <Button size="lg" onClick={() => upload()} disabled={r.busy}>
            이 코드로 바꾸기
          </Button>
        </PreviewSheet>
      )}

      <UploadWarnDialog
        problems={warn}
        uploadLabel="그래도 바꾸기"
        onFix={() => {
          setWarn(null);
          setPreview(false);
          setTimeout(scrollToFixGuide, 50);
        }}
        onUpload={() => {
          setWarn(null);
          void upload(true);
        }}
        onClose={() => setWarn(null)}
      />
    </>
  );
}

interface SecretsDraft {
  answers: { key: string; text: string }[];
  locked: { key: string; content: string; openAt: string; or: string }[];
}

function toSecretsDraft(app: AppDetail): SecretsDraft {
  const p = HtmlSecrets.safeParse(app.privateConfig ?? {});
  const s = p.success ? p.data : { answers: {}, locked: {} };
  return {
    answers: Object.entries(s.answers).map(([key, v]) => ({ key, text: v.join("\n") })),
    locked: Object.entries(s.locked).map(([key, v]) => ({
      key,
      content: v.content,
      openAt: v.openAt ?? "",
      or: v.or ?? "",
    })),
  };
}

/** 비밀 정답·잠긴 내용 보기·고치기(키는 HTML 이 쓰므로 값만 고칩니다) */
function SecretsSection(props: { app: AppDetail; onSaved: (a: AppDetail) => void }) {
  const [draft, setDraft] = useState(() => toSecretsDraft(props.app));
  const r = useRunner();
  // 새 코드·되돌리기로 비밀이 바뀌면 다시 채웁니다.
  // biome-ignore lint/correctness/useExhaustiveDependencies: 앱 버전이 바뀔 때만
  useEffect(() => setDraft(toSecretsDraft(props.app)), [props.app.version]);

  if (draft.answers.length + draft.locked.length === 0) {
    return (
      <Section title="비밀 정답·잠긴 내용">
        <p className="text-sm text-muted">
          없어요. AI에게 보낸 부탁 글의 규칙대로 비밀 블록을 넣어 올리면 여기에서 보고 고칠 수
          있어요.
        </p>
      </Section>
    );
  }

  const save = () => {
    const answers: Record<string, string[]> = {};
    for (const a of draft.answers) {
      const list = a.text
        .split("\n")
        .map((x) => x.trim())
        .filter(Boolean);
      if (!list.length) {
        r.setErr(`"${a.key}"의 정답을 하나 이상 적어 주세요.`);
        return;
      }
      answers[a.key] = list;
    }
    const locked: Record<string, { content: string; openAt?: string; or?: string }> = {};
    for (const l of draft.locked) {
      if (!l.content.trim()) {
        r.setErr(`"${l.key}"의 내용을 적어 주세요.`);
        return;
      }
      locked[l.key] = {
        content: l.content,
        ...(l.openAt.trim() && { openAt: l.openAt.trim() }),
        ...(l.or && { or: l.or }),
      };
    }
    void r.run(async () => {
      props.onSaved(
        await api.apps.update(props.app.id, {
          version: props.app.version,
          privateConfig: { answers, locked },
        }),
      );
    }, "비밀 정답을 저장했어요");
  };

  return (
    <Section title="비밀 정답·잠긴 내용">
      <p className="text-sm text-muted">만든 사람과 편집자만 볼 수 있어요.</p>
      {draft.answers.map((a, i) => (
        <div key={a.key}>
          <Label htmlFor={`ans-${a.key}`}>정답 · {a.key}</Label>
          <Textarea
            id={`ans-${a.key}`}
            value={a.text}
            autoGrow
            rows={1}
            className="min-h-0"
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                answers: d.answers.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)),
              }))
            }
          />
          <p className="mt-1 text-xs text-muted">한 줄에 하나씩. 띄어쓰기·대소문자는 무시해요.</p>
        </div>
      ))}
      {draft.locked.map((l, i) => {
        const patch = (p: Partial<SecretsDraft["locked"][number]>) =>
          setDraft((d) => ({
            ...d,
            locked: d.locked.map((x, j) => (j === i ? { ...x, ...p } : x)),
          }));
        return (
          <div key={l.key} className="space-y-2 rounded-md bg-ink/5 p-3">
            <Label htmlFor={`lock-${l.key}`} className="mb-0">
              잠긴 내용 · {l.key}
            </Label>
            <Textarea
              id={`lock-${l.key}`}
              value={l.content}
              autoGrow
              rows={2}
              onChange={(e) => patch({ content: e.target.value })}
            />
            <Input
              aria-label={`${l.key} 열리는 날`}
              value={l.openAt}
              placeholder="열리는 날 (예: 2027-05-01)"
              onChange={(e) => patch({ openAt: e.target.value })}
            />
            {l.or && <p className="text-xs text-muted">정답 "{l.or}"을 맞혀도 열려요.</p>}
          </div>
        );
      })}
      {r.err && <ErrorNote>{r.err}</ErrorNote>}
      <Button variant="secondary" className="w-full" onClick={save} disabled={r.busy}>
        비밀 정답 저장
      </Button>
    </Section>
  );
}

/** datetime-local 입력값(내 기기 시간대)으로 쓰는 모양 */
function localInputValue(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 깜짝 숨김(설계 4장 ⑨): 주인공은 공개 시각 전까지 이 앱을 열 수 없습니다. */
function SurpriseSection(props: { app: AppDetail; me: Me; onSaved: (a: AppDetail) => void }) {
  const [members, setMembers] = useState<SpaceMember[] | null>(null);
  const [hero, setHero] = useState("");
  const [at, setAt] = useState(() => localInputValue(new Date(Date.now() + 7 * 86400_000)));
  const r = useRunner();
  useEffect(() => {
    api.spaces
      .members(props.app.spaceId)
      .then((m) => setMembers(m.members))
      .catch(() => setMembers([]));
  }, [props.app.spaceId]);

  const s = props.app.surprise;
  const candidates = (members ?? []).filter(
    (m) => m.userId !== props.me.id && m.userId !== props.app.creatorId,
  );
  const heroName = (id: string) => members?.find((m) => m.userId === id)?.displayName ?? "주인공";

  return (
    <Section title="깜짝 숨김">
      {s ? (
        <>
          <p className="text-[15px]">
            🎁 <b>{heroName(s.userId)}</b>님에게{" "}
            {new Date(s.revealAt).toLocaleString("ko-KR", {
              month: "long",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
            까지 숨겨 두었어요.
          </p>
          <Button
            variant="secondary"
            className="w-full"
            disabled={r.busy}
            onClick={() =>
              r.run(async () => {
                props.onSaved(await api.apps.surprise.clear(props.app.id));
              }, "깜짝 숨김을 풀었어요")
            }
          >
            지금 풀기
          </Button>
        </>
      ) : (
        <>
          <p className="text-sm text-muted">
            생일 축하나 롤링페이퍼처럼 주인공 몰래 준비할 때 써요. 주인공은 정한 시각까지 이 앱을 열
            수 없어요.
          </p>
          {members !== null && candidates.length === 0 ? (
            <p className="text-sm text-muted">주인공으로 정할 수 있는 다른 멤버가 아직 없어요.</p>
          ) : (
            <>
              <div>
                <Label htmlFor="hero">주인공</Label>
                <select
                  id="hero"
                  value={hero}
                  onChange={(e) => setHero(e.target.value)}
                  className="h-11 w-full rounded-md border border-line bg-surface px-3 text-[15px]"
                >
                  <option value="">고르기</option>
                  {candidates.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label htmlFor="reveal-at">공개 시각</Label>
                <Input
                  id="reveal-at"
                  type="datetime-local"
                  value={at}
                  onChange={(e) => setAt(e.target.value)}
                />
              </div>
              <Button
                className="w-full"
                disabled={!hero || !at || r.busy}
                onClick={() => {
                  const when = new Date(at);
                  if (Number.isNaN(when.getTime())) {
                    r.setErr("공개 시각을 다시 골라 주세요.");
                    return;
                  }
                  void r.run(async () => {
                    props.onSaved(
                      await api.apps.surprise.set(props.app.id, {
                        userId: hero,
                        revealAt: when.toISOString(),
                      }),
                    );
                  }, "깜짝 숨김을 정했어요");
                }}
              >
                숨기기
              </Button>
            </>
          )}
        </>
      )}
      <p className="text-xs text-muted">
        주인공에게는 이 앱 주소를 보내지 마세요. 공개 시각이 지나면 주인공도 열 수 있어요.
      </p>
      {r.err && <ErrorNote>{r.err}</ErrorNote>}
    </Section>
  );
}
