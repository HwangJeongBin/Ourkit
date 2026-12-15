import { type AppRole, templateFixable } from "@ourkit/schema";
import {
  ChatCircleDots,
  DotsThreeVertical,
  PencilSimple,
  ShareNetwork,
  Storefront,
  Trash,
} from "@phosphor-icons/react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { Link, fixFeedbackUrl, navigate } from "../router";
import { Button } from "../ui/button";
import { Confirm } from "../ui/confirm";
import { ErrorNote } from "../ui/page";
import { useToast } from "../ui/toast";
import { storeSubmitUrl } from "./store-mine";

type AppRef = {
  id: string;
  spaceId: string;
  title?: string;
  myRole: AppRole | string;
  engine?: string;
  templateId?: string | null;
};

/** 직접 만든 HTML 앱(템플릿·스토어에서 가져온 앱이 아님)을 만든 사람이면 스토어에 올릴 수 있어요. */
function canSubmitToStore(app: AppRef) {
  return app.myRole === "creator" && app.engine === "html" && !app.templateId;
}

const CONFIRM_TITLE = "앱을 지울까요?";
const CONFIRM_TEXT =
  "공간 멤버 모두 이 앱과 안에 남긴 기록을 더 이상 볼 수 없어요. 공유 링크도 바로 닫혀요. 지운 앱은 되돌릴 수 없어요.";

/** 앱 지우기(서버도 만든 사람인지 확인). 끝나면 after, 없으면 공간으로 */
function useRemoveApp(app: AppRef, after?: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const remove = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.apps.remove(app.id);
      toast("앱을 지웠어요");
      if (after) after();
      else navigate(`/s/${app.spaceId}`, { replace: true });
    } catch (e) {
      const m = errorText(e);
      setErr(m);
      toast(m);
      setBusy(false);
    }
  };
  return { busy, err, remove };
}

/**
 * 앱 고치기 화면 맨 아래의 "앱 지우기". 지우는 건 만든 사람만(서버도 확인),
 * 편집자에게는 누가 지울 수 있는지만 알려 줍니다.
 */
export function DeleteAppSection(props: { app: AppRef }) {
  const { busy, err, remove } = useRemoveApp(props.app);
  if (props.app.myRole !== "creator") {
    return <p className="mt-8 text-center text-xs text-muted">앱은 만든 사람만 지울 수 있어요.</p>;
  }
  return (
    <div className="mt-8 text-center">
      {err && (
        <div className="mb-3 text-left">
          <ErrorNote>{err}</ErrorNote>
        </div>
      )}
      <Confirm
        trigger={
          <Button variant="ghost" size="sm" className="text-red-600" disabled={busy}>
            <Trash size={16} /> 앱 지우기
          </Button>
        }
        title={CONFIRM_TITLE}
        description={CONFIRM_TEXT}
        confirmLabel="지우기"
        danger
        onConfirm={remove}
      />
    </div>
  );
}

const ICON_BTN =
  "inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5 disabled:opacity-50";

/** 앱 화면 위 막대의 휴지통(만든 사람에게만). 고치기 화면 맨 아래까지 가지 않아도 되게. */
export function DeleteAppIconButton(props: { app: AppRef }) {
  const { busy, remove } = useRemoveApp(props.app);
  if (props.app.myRole !== "creator") return null;
  return (
    <Confirm
      trigger={
        <button type="button" aria-label="앱 지우기" className={ICON_BTN} disabled={busy}>
          <Trash size={22} />
        </button>
      }
      title={CONFIRM_TITLE}
      description={CONFIRM_TEXT}
      confirmLabel="지우기"
      danger
      onConfirm={remove}
    />
  );
}

/**
 * 공간 앱 목록의 "⋯" 메뉴: 고치기·공유·지우기를 앱을 열지 않고 바로(만든 사람·편집자에게만).
 * 지우기는 같은 창에서 한 번 더 묻습니다.
 * 기본 템플릿으로 만든 앱이면 멤버 누구나 '템플릿 고쳐 주세요'로 운영자에게 바라는 점을 보냅니다.
 */
export function AppMenuButton(props: { app: AppRef; onRemoved: () => void }) {
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const { busy, remove } = useRemoveApp(props.app, () => {
    setOpen(false);
    props.onRemoved();
  });
  const fixTemplate = templateFixable(props.app.templateId) ? props.app.templateId : null;
  const canManage = props.app.myRole !== "member";
  if (!canManage && !fixTemplate) return null;
  const isCreator = props.app.myRole === "creator";
  const item =
    "flex w-full items-center gap-3 rounded-md px-3 py-3 text-left text-[15px] hover:bg-ink/5";
  return (
    <AlertDialog.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setAsking(false);
      }}
    >
      <AlertDialog.Trigger asChild>
        <button type="button" aria-label={`${props.app.title ?? "앱"} 메뉴`} className={ICON_BTN}>
          <DotsThreeVertical size={22} weight="bold" />
        </button>
      </AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay
          className="fixed inset-0 z-40 bg-black/40"
          onClick={() => setOpen(false)}
        />
        <AlertDialog.Content className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-surface p-4 text-ink shadow-xl sm:bottom-auto sm:top-1/3">
          {asking ? (
            <>
              <AlertDialog.Title className="font-display text-xl">
                {CONFIRM_TITLE}
              </AlertDialog.Title>
              <AlertDialog.Description className="mt-2 text-[15px] text-muted">
                {CONFIRM_TEXT}
              </AlertDialog.Description>
              <div className="mt-5 flex gap-2">
                <Button variant="secondary" className="flex-1" onClick={() => setAsking(false)}>
                  취소
                </Button>
                <Button variant="danger" className="flex-1" onClick={remove} disabled={busy}>
                  지우기
                </Button>
              </div>
            </>
          ) : (
            <>
              <AlertDialog.Title className="truncate px-3 pb-1 font-semibold">
                {props.app.title ?? "앱"}
              </AlertDialog.Title>
              <AlertDialog.Description className="sr-only">앱 메뉴</AlertDialog.Description>
              {canManage && (
                <>
                  <Link to={`/a/${props.app.id}/edit`} className={item}>
                    <PencilSimple size={20} /> 앱 고치기
                  </Link>
                  <Link to={`/a/${props.app.id}/share`} className={item}>
                    <ShareNetwork size={20} /> 공유하기
                  </Link>
                </>
              )}
              {canSubmitToStore(props.app) && (
                <Link to={storeSubmitUrl(props.app.id)} className={item}>
                  <Storefront size={20} /> 스토어에 올리기
                </Link>
              )}
              {fixTemplate && (
                <Link to={fixFeedbackUrl(fixTemplate, "app", props.app.spaceId)} className={item}>
                  <ChatCircleDots size={20} /> 템플릿 고쳐 주세요
                </Link>
              )}
              {!canManage ? null : isCreator ? (
                <button
                  type="button"
                  className={`${item} text-red-600`}
                  onClick={() => setAsking(true)}
                >
                  <Trash size={20} /> 앱 지우기
                </button>
              ) : (
                <p className="px-3 py-2 text-xs text-muted">앱은 만든 사람만 지울 수 있어요.</p>
              )}
              <AlertDialog.Cancel asChild>
                <Button variant="secondary" className="mt-2 w-full">
                  닫기
                </Button>
              </AlertDialog.Cancel>
            </>
          )}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
