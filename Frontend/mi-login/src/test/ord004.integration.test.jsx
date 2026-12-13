import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

const API = "http://localhost:5032";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

// ORD-004 solo ofrece «En reparación → Lista para retiro»; el resto tiene su propio flujo.
const NEXT_STATUSES = { IN_REPAIR: ["READY_FOR_PICKUP"] };

// Backend falso: replica el contrato de ORD-004 en memoria, sin red ni base de datos.
function createBackend({ failStatus = false } = {}) {
  const orders = [
    {
      orderId: 3004,
      orderNumber: 3004,
      clientId: "c1",
      clientName: "Cliente Prueba",
      equipmentType: "Notebook",
      brandModel: "Lenovo ThinkPad",
      status: "IN_REPAIR",
      receivedAt: "2026-11-09T13:00:00Z",
      allowedNextStatuses: [...NEXT_STATUSES.IN_REPAIR],
    },
    {
      orderId: 3006,
      orderNumber: 3006,
      clientId: "c1",
      clientName: "Cliente Prueba",
      equipmentType: "Impresora",
      brandModel: "HP LaserJet",
      status: "DELIVERED",
      receivedAt: "2026-11-08T12:00:00Z",
      allowedNextStatuses: [],
    },
  ];

  const logs = {
    3004: [
      {
        logId: "l2",
        orderId: 3004,
        userId: "t1",
        responsibleName: "Técnico Prueba",
        status: "IN_REPAIR",
        comment: "Repuesto instalado.",
        createdAt: "2026-11-10T18:30:00Z",
      },
    ],
    3006: [],
  };

  const calls = [];

  const fetchMock = vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();
    calls.push({ url, method, body: options.body, credentials: options.credentials });

    if (method === "POST" && url.endsWith("/api/auth/login")) {
      return json({ name: "Técnico Prueba", email: "tecnico@tecnofix.cl", role: "TECHNICIAN" });
    }

    if (method === "GET" && url === `${API}/api/technician/orders`) {
      return json(orders);
    }

    const logsMatch = url.match(/\/api\/technician\/orders\/(\d+)\/logs$/);
    if (method === "GET" && logsMatch) {
      return json(logs[Number(logsMatch[1])] ?? []);
    }

    const statusMatch = url.match(/\/api\/technician\/orders\/(\d+)\/status$/);
    if (method === "PATCH" && statusMatch) {
      if (failStatus) return json({ message: "La transición de estado no es válida" }, 400);

      const orderId = Number(statusMatch[1]);
      const { status, comment } = JSON.parse(options.body);
      const order = orders.find((item) => item.orderId === orderId);
      order.status = status;
      order.allowedNextStatuses = NEXT_STATUSES[status] ?? [];
      logs[orderId].unshift({
        logId: "l3",
        orderId,
        userId: "t1",
        responsibleName: "Técnico Prueba",
        status,
        comment,
        createdAt: "2026-11-11T12:00:00Z",
      });

      return json({
        message: "Estado de la orden actualizado exitosamente.",
        status,
        clientNotified: true,
        notificationChannel: "EMAIL",
        notificationDetail: "Correo enviado a cliente@tecnofix.cl",
        pdfFileName: `bitacora-orden-${orderId}.pdf`,
      });
    }

    return json({ message: `Mock no implementado: ${method} ${url}` }, 404);
  });

  return { calls, fetchMock, orders };
}

// Inicia sesión como técnico con el formulario real y entra a «Estado de órdenes».
async function openOrderStatus() {
  const { container } = render(<App />);

  fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "tecnico@tecnofix.cl" } });
  fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
  // En jsdom el click del submit del login no dispara el evento submit.
  fireEvent.submit(container.querySelector("form"));

  fireEvent.click(await screen.findByRole("button", { name: /estado de órdenes/i }));
  await screen.findByRole("heading", { name: "Actualizar estado de la orden" });
}

const orderRow = (number) => screen.findByRole("row", { name: new RegExp(`#${number}`) });

async function selectOrder(user, number, action) {
  const row = await orderRow(number);
  await user.click(within(row).getByRole("button", { name: action }));
  return row;
}

describe("ORD-004 en el frontend", () => {
  it("pasa la orden a Lista para retiro tras confirmar y muestra el aviso al cliente", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    await openOrderStatus();

    const row = await orderRow(3004);
    expect(within(row).getByText("Cliente Prueba")).toBeInTheDocument();
    expect(within(row).getByText("En reparación")).toBeInTheDocument();
    const listCall = backend.calls.find((call) => call.url === `${API}/api/technician/orders`);
    expect(listCall.credentials).toBe("include");

    await selectOrder(user, 3004, "Actualizar");
    expect(await screen.findByText("Repuesto instalado.")).toBeInTheDocument();
    expect(screen.getByLabelText(/nuevo estado/i)).toHaveValue("READY_FOR_PICKUP");

    await user.type(screen.getByLabelText(/comentario del avance/i), "Equipo listo para retiro.");
    await user.click(screen.getByRole("button", { name: "Actualizar estado" }));

    const dialog = screen.getByRole("alertdialog", { name: "¿Está seguro?" });
    expect(dialog).toHaveTextContent("#3004");
    expect(dialog).toHaveTextContent(/lista para retiro/i);
    expect(dialog).toHaveTextContent(/correo con la bitácora/i);
    await user.click(within(dialog).getByRole("button", { name: "Sí, actualizar estado" }));

    const patchCall = backend.calls.find((call) => call.method === "PATCH");
    expect(patchCall.url).toBe(`${API}/api/technician/orders/3004/status`);
    expect(JSON.parse(patchCall.body)).toEqual({ status: "READY_FOR_PICKUP", comment: "Equipo listo para retiro." });

    const success = await screen.findByRole("status");
    expect(success).toHaveTextContent("Estado de la orden actualizado exitosamente.");
    expect(success).toHaveTextContent("Cliente notificado.");
    expect(success).toHaveTextContent("PDF: bitacora-orden-3004.pdf");

    await waitFor(() => {
      expect(within(row).getByText("Lista para retiro")).toBeInTheDocument();
    });
    expect(await screen.findByText("Equipo listo para retiro.")).toBeInTheDocument();
    // Desde «Lista para retiro» la entrega se registra en ORD-006, no aquí.
    expect(screen.getByText("La entrega del equipo se registra en «Entregas».")).toBeInTheDocument();
  });

  it("permite ampliar y reducir la bitácora", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", createBackend().fetchMock);
    await openOrderStatus();

    await selectOrder(user, 3004, "Actualizar");
    const expandButton = await screen.findByRole("button", { name: "Ampliar la bitácora" });
    expect(expandButton).toHaveAttribute("aria-expanded", "false");

    await user.click(expandButton);
    const collapseButton = screen.getByRole("button", { name: "Reducir la bitácora" });
    expect(collapseButton).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseButton);
    expect(screen.getByRole("button", { name: "Ampliar la bitácora" })).toBeInTheDocument();
  });

  it("exige el comentario del avance antes de pedir confirmación", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    await openOrderStatus();

    await selectOrder(user, 3004, "Actualizar");
    await user.click(screen.getByRole("button", { name: "Actualizar estado" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Debe ingresar un comentario del avance");
    expect(backend.calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("no actualiza el estado si se cancela la confirmación", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    await openOrderStatus();

    const row = await selectOrder(user, 3004, "Actualizar");
    await user.type(screen.getByLabelText(/comentario del avance/i), "Avance parcial.");
    await user.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(backend.calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(within(row).getByText("En reparación")).toBeInTheDocument();
    expect(screen.getByLabelText(/comentario del avance/i)).toHaveValue("Avance parcial.");
  });

  it("mantiene el estado si el backend rechaza la transición", async () => {
    const user = userEvent.setup();
    const backend = createBackend({ failStatus: true });
    vi.stubGlobal("fetch", backend.fetchMock);
    await openOrderStatus();

    const row = await selectOrder(user, 3004, "Actualizar");
    await user.type(screen.getByLabelText(/comentario del avance/i), "Listo.");
    await user.click(screen.getByRole("button", { name: "Actualizar estado" }));
    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Sí, actualizar estado" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("La transición de estado no es válida");
    expect(within(row).getByText("En reparación")).toBeInTheDocument();
    expect(backend.orders[0].status).toBe("IN_REPAIR");
  });

  it("no permite modificar una orden entregada", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", createBackend().fetchMock);
    await openOrderStatus();

    await selectOrder(user, 3006, "Ver bitácora");

    expect(screen.getByText("Sin transiciones disponibles")).toBeInTheDocument();
    expect(screen.getByText("La orden ya fue entregada y no puede modificarse.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Actualizar estado" })).not.toBeInTheDocument();
  });
});
