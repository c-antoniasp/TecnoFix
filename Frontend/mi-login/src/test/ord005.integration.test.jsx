import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import App from "../App";

// jsdom reconoce <dialog>, pero no implementa la apertura modal.
if (!HTMLDialogElement.prototype.showModal) {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value() { this.setAttribute("open", ""); } },
    close: { configurable: true, value() { this.removeAttribute("open"); } },
  });
}

const receivedAt = "2026-11-15T13:30:00Z";
const quotedAt = "2026-11-16T12:10:00Z";
const decisionDate = "2026-11-16T15:15:00Z";

function mockBackend({ failListAfterDecision = false } = {}) {
  const quoted = {
    order: {
      orderId: 1, orderNumber: 1, status: "QUOTED", receivedAt,
      equipmentType: "Notebook", brandModel: "Lenovo ThinkPad", reportedFailure: "No enciende",
    },
    budget: { technicalDiagnosis: "Cargador dañado", laborCost: 8000, partsCost: 10000, totalCost: 18000 },
    canDecideBudget: true, availableForPickup: false, decisionDate: null,
  };
  const received = {
    order: {
      orderId: 2, orderNumber: 2, status: "RECEIVED", receivedAt,
      equipmentType: "Monitor", brandModel: "Samsung", reportedFailure: "Pantalla parpadea",
    },
    budget: null, canDecideBudget: false, availableForPickup: false, decisionDate: null,
  };
  const history = [
    { id: "received", status: "RECEIVED", loggedAt: receivedAt },
    { id: "quoted", status: "QUOTED", loggedAt: quotedAt },
  ];

  const fetchMock = vi.fn(async (url, options) => {
    const { pathname } = new URL(url);
    switch (pathname) {
      case "/api/auth/login":
        return Response.json({ name: "Cliente", email: "cliente@example.test", role: "CLIENT" });
      case "/api/repair-orders/mine":
        if (failListAfterDecision && quoted.decisionDate) {
          return Response.json({ message: "No se pudo actualizar el listado de órdenes." }, { status: 503 });
        }
        return Response.json([quoted, received]);
      case "/api/repair-orders/1/tracking":
        return Response.json({ detail: quoted, serialNumber: "SN-1001", accessories: "Cargador", history });
      case "/api/repair-orders/2/tracking":
        return Response.json({ detail: received, serialNumber: null, accessories: null, history: [] });
      case "/api/repair-orders/1/budget-decision": {
        const { approved } = JSON.parse(options.body);
        const status = approved ? "IN_REPAIR" : "REJECTED";
        const message = approved ? "Presupuesto aprobado." : "Presupuesto rechazado.";
        quoted.order.status = status;
        quoted.canDecideBudget = false;
        quoted.availableForPickup = !approved;
        quoted.decisionDate = decisionDate;
        history.push({ id: "decision", status, loggedAt: decisionDate });
        return Response.json({ status, decisionDate, availableForPickup: !approved, message });
      }
      default:
        return Response.json({ message: "Ruta no encontrada" }, { status: 404 });
    }
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function openClientOrders() {
  const { container } = render(<App />);
  fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "cliente@example.test" } });
  fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
  fireEvent.submit(container.querySelector("form"));
  fireEvent.click(await screen.findByRole("button", { name: /órdenes/i }));
}

it("muestra el detalle y el historial de la orden seleccionada, con estados vacíos al cambiar de orden", async () => {
  const user = userEvent.setup();
  const fetchMock = mockBackend();
  await openClientOrders();

  await user.click(await screen.findByRole("button", { name: /orden #1/i }));
  const panel = screen.getByRole("region", { name: "Orden #1" });
  const history = within(await within(panel).findByRole("list", { name: "Historial de estados" }));
  const [received, quoted] = history.getAllByRole("listitem");
  expect(received).toHaveTextContent("Recibida");
  expect(quoted).toHaveTextContent("Presupuestada");
  for (const [entry, date] of [[received, receivedAt], [quoted, quotedAt]]) {
    const time = within(entry).getByText(/2026.*\d{2}:\d{2}/);
    expect(time).toHaveAttribute("datetime", date);
  }
  expect(within(panel).getByText("Notebook · Lenovo ThinkPad")).toBeInTheDocument();
  expect(within(panel).getByText("SN-1001")).toBeInTheDocument();
  expect(within(panel).getByText("No enciende")).toBeInTheDocument();
  expect(within(panel).getByText("Cargador dañado")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/repair-orders\/1\/tracking$/), expect.objectContaining({ credentials: "include" }));

  await user.click(screen.getByRole("button", { name: /orden #2/i }));
  expect(await screen.findByText("Esta orden aún no tiene presupuesto.")).toBeInTheDocument();
  expect(screen.getByText("Esta orden aún no tiene cambios de estado registrados.")).toBeInTheDocument();
  expect(screen.queryByText("Cargador dañado")).not.toBeInTheDocument();
});

it("vuelve a consultar el seguimiento al confirmar un presupuesto y muestra el nuevo evento", async () => {
  const user = userEvent.setup();
  const fetchMock = mockBackend();
  await openClientOrders();
  await user.click(await screen.findByRole("button", { name: /orden #1/i }));
  await user.click(await screen.findByRole("button", { name: "Aprobar presupuesto" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));
  expect(fetchMock).not.toHaveBeenCalledWith(expect.stringMatching(/\/budget-decision$/), expect.anything());

  await user.click(screen.getByRole("button", { name: "Aprobar presupuesto" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sí, aprobar" }));

  expect(await screen.findByText("Presupuesto aprobado.")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/budget-decision$/), expect.objectContaining({
    method: "PUT", body: JSON.stringify({ approved: true }),
  }));
  const history = within(await screen.findByRole("list", { name: "Historial de estados" }));
  const lastEvent = history.getAllByRole("listitem").at(-1);
  expect(lastEvent).toHaveTextContent("En reparación");
  expect(lastEvent.querySelector("time")).toHaveAttribute("datetime", decisionDate);
  expect(screen.queryByRole("button", { name: "Aprobar presupuesto" })).not.toBeInTheDocument();
});

it("conserva el estado confirmado al rechazar un presupuesto si falla la recarga del listado", async () => {
  const user = userEvent.setup();
  const fetchMock = mockBackend({ failListAfterDecision: true });
  await openClientOrders();
  await user.click(await screen.findByRole("button", { name: /orden #1/i }));
  await user.click(await screen.findByRole("button", { name: "Rechazar presupuesto" }));
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sí, rechazar" }));

  expect(await screen.findByText("Presupuesto rechazado.")).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/budget-decision$/), expect.objectContaining({
    method: "PUT", body: JSON.stringify({ approved: false }),
  }));
  expect(await screen.findByText("No se pudo actualizar el listado de órdenes.")).toBeInTheDocument();
  expect(await screen.findByText("Equipo disponible para retiro sin reparar.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /orden #1/i })).toHaveTextContent("Rechazada");
});
