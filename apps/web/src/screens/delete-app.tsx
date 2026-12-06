import { Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "../api";
import { errorText } from "../lib/errors";
import { navigate } from "../router";
import { Button } from "../ui/button";
import { Confirm } from "../ui/confirm";
import { ErrorNote } from "../ui/page";
import { useToast } from "../ui/toast";

/**
 * 앱 고치기 화면 맨 아래의 "앱 지우기". 지우는 건 만든 사람만(서버도 확인),
 * 편집자에게는 누가 지울 수 있는지만 알려 줍니다.
 */
export function DeleteAppSection(props: {
  app: { id: string; spaceId: string; myRole: string };
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (props.app.myRole !== "creator") {
    return <p className="mt-8 text-center text-xs text-muted">앱은 만든 사람만 지울 수 있어요.</p>;
  }
  const remove = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api.apps.remove(props.app.id);
      toast("앱을 지웠어요");
      navigate(`/s/${props.app.spaceId}`, { replace: true });
    } catch (e) {
      setErr(errorText(e));
      setBusy(false);
    }
  };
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
        title="앱을 지울까요?"
        description="공간 멤버 모두 이 앱과 안에 남긴 기록을 더 이상 볼 수 없어요. 공유 링크도 바로 닫혀요. 지운 앱은 되돌릴 수 없어요."
        confirmLabel="지우기"
        danger
        onConfirm={remove}
      />
    </div>
  );
}
