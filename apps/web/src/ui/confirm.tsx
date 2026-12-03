// shadcn/ui AlertDialog(MIT, Radix Primitives 기반)를 바탕으로 고친 확인 창입니다.
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import type { ReactNode } from "react";
import { Button } from "./button";

export function Confirm(props: {
  trigger: ReactNode;
  title: string;
  description?: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger asChild>{props.trigger}</AlertDialog.Trigger>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <AlertDialog.Content className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-surface p-5 text-ink shadow-xl sm:bottom-auto sm:top-1/3">
          <AlertDialog.Title className="font-display text-xl">{props.title}</AlertDialog.Title>
          {props.description && (
            <AlertDialog.Description className="mt-2 text-[15px] text-muted">
              {props.description}
            </AlertDialog.Description>
          )}
          <div className="mt-5 flex gap-2">
            <AlertDialog.Cancel asChild>
              <Button variant="secondary" className="flex-1">
                취소
              </Button>
            </AlertDialog.Cancel>
            <AlertDialog.Action asChild>
              <Button
                variant={props.danger ? "danger" : "default"}
                className="flex-1"
                onClick={props.onConfirm}
              >
                {props.confirmLabel}
              </Button>
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
