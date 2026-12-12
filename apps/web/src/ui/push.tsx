import { Bell, BellSlash, X } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { api } from "../api";
import { native } from "../lib/native";
import { track } from "../lib/track";
import { Button } from "./button";
import { useToast } from "./toast";

/**
 * 휴대폰 알림(4-3) 화면 조각. 알림을 보낼 수 있는 앱(Firebase 설정 포함)에서만 보이고, 웹에서는 아무것도 그리지 않습니다.
 */
const LATER_KEY = "ourkit.pushBanner";

function laterSaved() {
  try {
    return localStorage.getItem(LATER_KEY) === "later";
  } catch {
    return false;
  }
}

/** 공간 화면 위쪽: 앱을 처음 켤 때가 아니라 공간에 들어왔을 때 알림을 권합니다. */
export function PushBanner() {
  const toast = useToast();
  const push = native()?.push ?? null;
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!push || laterSaved()) return;
    let alive = true;
    push
      .permission()
      .then((p) => alive && setShow(p === "prompt"))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [push]);

  if (!push || !show) return null;
  const later = () => {
    setShow(false);
    track({ name: "push_prompt", props: { action: "later" } });
    try {
      localStorage.setItem(LATER_KEY, "later");
    } catch {
      // 저장이 막혀도 이번에는 닫힘
    }
  };
  const enable = async () => {
    setShow(false);
    const p = await push.enable().catch(() => "denied" as const);
    track({ name: "push_prompt", props: { action: p === "granted" ? "on" : "deny" } });
    toast(p === "granted" ? "알림을 켰어요" : "휴대폰 설정에서 Ourkit 알림을 허용해 주세요");
  };
  return (
    <div className="mb-4 flex items-center gap-2 rounded-lg bg-accent/10 px-3 py-2.5">
      <Bell size={20} weight="fill" className="shrink-0 text-accent" />
      <span className="min-w-0 flex-1 text-sm">새 소식·새 멤버 알림 받기</span>
      <Button size="sm" onClick={enable}>
        켜기
      </Button>
      <button
        type="button"
        aria-label="나중에"
        onClick={later}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-ink/5"
      >
        <X size={16} />
      </button>
    </div>
  );
}

/** 위 막대의 종 버튼: 이 공간(또는 이 앱) 알림 끄기·켜기 */
export function PushMuteButton(props: { kind: "space" | "app"; id: string }) {
  const toast = useToast();
  const push = native()?.push ?? null;
  const [muted, setMuted] = useState<boolean | null>(null);
  const target = props.kind === "space" ? api.spaces.push : api.apps.push;

  useEffect(() => {
    if (!push) return;
    let alive = true;
    target
      .get(props.id)
      .then((r) => alive && setMuted(r.muted))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [push, target, props.id]);

  if (!push || muted === null) return null;
  const what = props.kind === "space" ? "이 공간" : "이 앱";
  const toggle = async () => {
    try {
      const r = await target.set(props.id, !muted);
      setMuted(r.muted);
      toast(r.muted ? `${what} 알림을 껐어요` : `${what} 알림을 켰어요`);
    } catch {
      toast("잠시 후 다시 해 주세요");
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={muted ? `${what} 알림 켜기` : `${what} 알림 끄기`}
      aria-pressed={!muted}
      className="inline-flex h-10 w-10 items-center justify-center rounded-md hover:bg-ink/5"
    >
      {muted ? <BellSlash size={22} className="text-muted" /> : <Bell size={22} />}
    </button>
  );
}
