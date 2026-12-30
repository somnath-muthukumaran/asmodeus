// A dialog with a form. It asks before something that was written is lost.
import { Dialog } from "@asmodeus/ui";
import type { ReactNode } from "react";
import { useParts } from "./context.ts";

export type FormDialogProps = {
  title: string;
  description?: string;
  /** What is lost by closing it now. Left out when nothing is. */
  lost?: string | undefined;
  /** Closed for good, after the question if there was one. */
  onClose: () => void;
  /** Gets what a Cancel button calls. */
  children: (close: () => void) => ReactNode;
};

export function FormDialog({
  title,
  description,
  lost,
  onClose,
  children,
}: FormDialogProps) {
  const { ask } = useParts();
  const close = () => {
    if (!lost) {
      onClose();
      return;
    }
    ask({
      title: "Close without saving?",
      text: lost,
      confirmLabel: "Close without saving",
      danger: true,
      run: onClose,
    });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      title={title}
      {...(description && { description })}
    >
      {children(close)}
    </Dialog>
  );
}
