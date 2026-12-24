/**
 * A yes/no question in a modal `<dialog>`, in place of `window.confirm()`.
 *
 * `confirm()` is not reliable: a browser may decline to show it and return
 * `false` on the spot — after the user ticked "prevent this page from creating
 * additional dialogs", when the tab is not focused, or inside an embedding
 * app — so the action silently never happens. A dialog the page draws itself
 * always appears.
 *
 * The buttons are submitters of a `<form method="dialog">`, which closes the
 * dialog with the pressed button's `value` as its `returnValue` and needs no
 * script. (Invoker commands would say the same with `commandfor`, but iOS
 * Safari only has them from 26.2.) Escape and the backdrop close it with no
 * value, which reads as "no".
 *
 * The dialog is part of the component's own tree, so its `css()` styles load
 * like any other: create one with the component's `handle.update`, render
 * `view()` somewhere in the tree, and `await ask(...)`.
 */

import { css, ref } from "@remix-run/component";
import * as ui from "@remix-kbn/daisyui/components";

export interface ConfirmDialogOptions {
  /** Label of the button that answers yes. */
  confirmLabel?: string;
  /** Show the yes button as destructive. */
  danger?: boolean;
}

interface Pending extends Required<ConfirmDialogOptions> {
  /** Keys the `<dialog>`, so each question gets a fresh one. */
  id: number;
  message: string;
  resolve: (ok: boolean) => void;
}

export const createConfirmDialog = (update: () => void) => {
  let pending: Pending | null = null;
  let lastId = 0;

  const ask = (
    message: string,
    { confirmLabel = "OK", danger = false }: ConfirmDialogOptions = {},
  ): Promise<boolean> =>
    new Promise((resolve) => {
      // A second question answers the first with "no".
      pending?.resolve(false);
      pending = { id: ++lastId, message, confirmLabel, danger, resolve };
      update();
    });

  const view = () => {
    const current = pending;
    if (!current) return null;
    return (
      <dialog
        key={current.id}
        mix={[
          ui.modal,
          ref((dialog: HTMLDialogElement, signal) => {
            dialog.addEventListener("close", () => {
              current.resolve(dialog.returnValue === "ok");
              if (pending === current) {
                pending = null;
                update();
              }
            }, { once: true, signal });
            dialog.showModal();
          }),
        ]}
      >
        <div mix={[ui.modalBox]}>
          <p
            mix={[css({
              whiteSpace: "pre-line",
            })]}
          >
            {current.message}
          </p>
          <form method="dialog" mix={[ui.modalAction]}>
            {/* Focused first, so a stray Enter does not confirm. */}
            <button type="submit" value="cancel" autofocus mix={[ui.btn()]}>
              キャンセル
            </button>
            <button
              type="submit"
              value="ok"
              mix={[
                ui.btn({ variant: current.danger ? "error" : "primary" }),
              ]}
            >
              {current.confirmLabel}
            </button>
          </form>
        </div>
        {/* daisyUI's backdrop: a click outside the box submits this empty form. */}
        <form method="dialog" mix={[ui.modalBackdrop]}>
          <button type="submit">閉じる</button>
        </form>
      </dialog>
    );
  };

  return { ask, view };
};
