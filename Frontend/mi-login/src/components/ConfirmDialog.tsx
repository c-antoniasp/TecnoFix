import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";
import "./ConfirmDialog.css";

interface ConfirmDialogProps {
  open: boolean;
  // Texto de la pregunta, por ejemplo «¿Está seguro de registrarse?».
  message: ReactNode;
  // Acción concreta del botón afirmativo, por ejemplo «Sí, registrar».
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

// Único diálogo de confirmación «¿Está seguro?» exigido por la ERS (REQ NF01) antes de
// registrar, editar, habilitar, deshabilitar o decidir. Todas las pantallas lo usan para
// que los botones se vean y se comporten igual.
export default function ConfirmDialog({
  open,
  message,
  confirmLabel,
  cancelLabel = "Cancelar",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const messageId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !open) return;

    // showModal deja el diálogo sobre cualquier otro modal y mantiene el foco dentro.
    // jsdom no lo implementa, por eso el respaldo con el atributo open.
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");

    return () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
    };
  }, [open]);

  if (!open) return null;

  return (
    <dialog
      ref={dialogRef}
      className="tf-confirmDialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={messageId}
      onCancel={(event) => {
        // Esc equivale a «Cancelar»; el estado lo controla la pantalla.
        event.preventDefault();
        onCancel();
      }}
    >
      <h3 id={titleId} className="tf-confirmDialogTitle">¿Está seguro?</h3>
      <p id={messageId} className="tf-confirmDialogText">{message}</p>
      <div className="tf-confirmDialogActions">
        <button type="button" className="tf-confirmDialogButton" onClick={onCancel}>
          {cancelLabel}
        </button>
        <button type="button" className="tf-confirmDialogButton is-primary" onClick={onConfirm} autoFocus>
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
