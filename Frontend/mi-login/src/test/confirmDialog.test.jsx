import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ConfirmDialog from "../components/ConfirmDialog";

// NF01: todas las pantallas confirman con el mismo diálogo «¿Está seguro?».
describe("ConfirmDialog", () => {
  it("no se muestra mientras está cerrado", () => {
    render(<ConfirmDialog open={false} message="¿Está seguro?" confirmLabel="Sí, registrar" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("muestra el título, el mensaje y la acción concreta", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        open
        message="¿Está seguro de que desea aprobar este presupuesto?"
        confirmLabel="Sí, aprobar"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    const dialog = screen.getByRole("alertdialog", { name: "¿Está seguro?" });
    expect(dialog).toHaveAccessibleDescription("¿Está seguro de que desea aprobar este presupuesto?");

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Sí, aprobar" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("Esc equivale a cancelar", () => {
    const onCancel = vi.fn();
    render(<ConfirmDialog open message="¿Está seguro?" confirmLabel="Sí, registrar" onConfirm={() => {}} onCancel={onCancel} />);

    fireEvent(screen.getByRole("alertdialog"), new Event("cancel", { cancelable: true }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
