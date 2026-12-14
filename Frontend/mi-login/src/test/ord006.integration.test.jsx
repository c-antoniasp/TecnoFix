import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

const API = "http://localhost:5032/api";

const order = (orderId, status, extra = {}) => ({
  orderId,
  orderNumber: orderId,
  clientName: "Juan Pérez",
  clientRut: "12345670K",
  equipmentType: "Notebook",
  brandModel: `Equipo ${orderId}`,
  serialNumber: null,
  accessories: null,
  status,
  totalCost: 40000,
  receivedAt: "2026-12-01T13:00:00Z",
  deliveredAt: null,
  pickupName: null,
  deliveryNotes: null,
  ...extra,
});

// Backend falso de ORD-006: una orden lista para retiro, una rechazada y una en reparación.
function createBackend({ deliveryResponse } = {}) {
  const calls = [];
  const orders = [order(1, "READY_FOR_PICKUP"), order(2, "REJECTED"), order(3, "IN_REPAIR")];
  vi.stubGlobal("fetch", vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });

    if (method === "POST" && url === `${API}/auth/login`) {
      return Response.json({ name: "Ana Rojas", email: "ana@tecnofix.cl", role: "TECHNICIAN" });
    }
    if (method === "GET" && url === `${API}/repair-orders/deliveries`) {
      return Response.json(orders);
    }
    const delivery = url.match(/\/repair-orders\/(\d+)\/delivery$/);
    if (method === "POST" && delivery) {
      if (deliveryResponse) return deliveryResponse;
      const body = JSON.parse(options.body);
      return Response.json({
        orderNumber: Number(delivery[1]),
        status: "DELIVERED",
        pickupName: body.pickupName,
        deliveryNotes: body.deliveryNotes ?? null,
        deliveredAt: "2026-12-13T15:00:00Z",
        message: "Entrega registrada exitosamente.",
      });
    }
    return Response.json([]);
  }));
  return calls;
}

async function openDeliveries() {
  const { container } = render(<App />);
  fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "ana@tecnofix.cl" } });
  fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
  fireEvent.submit(container.querySelector("form"));
  fireEvent.click(await screen.findByRole("button", { name: /entregas/i }));
  await screen.findByRole("heading", { name: "Entrega de equipos" });
  return screen.findByRole("region", { name: "Listado de órdenes" });
}

function rowOf(list, brandModel) {
  return within(list).getByText(brandModel).closest("tr");
}

const deliveryCalls = (calls) => calls.filter((call) => call.url.endsWith("/delivery"));

describe("ORD-006 en el frontend", () => {
  it("lista por defecto solo las órdenes listas para retiro o rechazadas", async () => {
    createBackend();
    const list = await openDeliveries();

    expect(await within(list).findByText("Equipo 1")).toBeInTheDocument();
    expect(within(list).getByText("Equipo 2")).toBeInTheDocument();
    expect(within(list).queryByText("Equipo 3")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filtrar órdenes para entrega"), { target: { value: "all" } });
    expect(within(list).getByText("Equipo 3")).toBeInTheDocument();
  });

  it("no permite entregar una orden que aún no está lista", async () => {
    const calls = createBackend();
    const list = await openDeliveries();
    await within(list).findByText("Equipo 1");
    fireEvent.change(screen.getByLabelText("Filtrar órdenes para entrega"), { target: { value: "all" } });

    fireEvent.click(within(rowOf(list, "Equipo 3")).getByRole("button", { name: "Registrar entrega" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El equipo aún no está listo para retiro");
    expect(deliveryCalls(calls)).toHaveLength(0);
  });

  it("exige el nombre de quien retira", async () => {
    const calls = createBackend();
    const list = await openDeliveries();
    await within(list).findByText("Equipo 1");
    fireEvent.click(within(rowOf(list, "Equipo 1")).getByRole("button", { name: "Registrar entrega" }));

    const form = screen.getByRole("region", { name: "Formulario de entrega" });
    fireEvent.change(within(form).getByLabelText(/nombre de quien retira/i), { target: { value: "   " } });
    fireEvent.click(within(form).getByRole("button", { name: "Registrar entrega" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Debe completar el campo Nombre de quien retira el equipo");
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deliveryCalls(calls)).toHaveLength(0);
  });

  it("registra la entrega de una orden rechazada tras confirmar (NF01)", async () => {
    const calls = createBackend();
    const list = await openDeliveries();
    await within(list).findByText("Equipo 2");
    fireEvent.click(within(rowOf(list, "Equipo 2")).getByRole("button", { name: "Registrar entrega" }));

    const form = screen.getByRole("region", { name: "Formulario de entrega" });
    fireEvent.change(within(form).getByLabelText(/nombre de quien retira/i), { target: { value: "  María González " } });
    fireEvent.change(within(form).getByLabelText(/observaciones/i), { target: { value: "Sin reparar" } });
    fireEvent.click(within(form).getByRole("button", { name: "Registrar entrega" }));

    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("¿Está seguro de registrar la entrega de la orden #2 a María González?");
    fireEvent.click(within(dialog).getByRole("button", { name: "Sí, registrar entrega" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Entrega registrada exitosamente.");
    expect(deliveryCalls(calls)).toEqual([
      expect.objectContaining({
        url: `${API}/repair-orders/2/delivery`,
        method: "POST",
        body: { pickupName: "María González", deliveryNotes: "Sin reparar" },
      }),
    ]);
    // Entregada, sale del filtro de órdenes pendientes.
    expect(within(list).queryByText("Equipo 2")).not.toBeInTheDocument();
  });

  it("no registra nada si se cancela la confirmación", async () => {
    const calls = createBackend();
    const list = await openDeliveries();
    await within(list).findByText("Equipo 1");
    fireEvent.click(within(rowOf(list, "Equipo 1")).getByRole("button", { name: "Registrar entrega" }));

    const form = screen.getByRole("region", { name: "Formulario de entrega" });
    fireEvent.change(within(form).getByLabelText(/nombre de quien retira/i), { target: { value: "Juan Pérez" } });
    fireEvent.click(within(form).getByRole("button", { name: "Registrar entrega" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(deliveryCalls(calls)).toHaveLength(0);
  });

  it("muestra el mensaje del backend si la entrega es rechazada", async () => {
    createBackend({
      deliveryResponse: Response.json({ message: "El equipo aún no está listo para retiro" }, { status: 400 }),
    });
    const list = await openDeliveries();
    await within(list).findByText("Equipo 1");
    fireEvent.click(within(rowOf(list, "Equipo 1")).getByRole("button", { name: "Registrar entrega" }));

    const form = screen.getByRole("region", { name: "Formulario de entrega" });
    fireEvent.change(within(form).getByLabelText(/nombre de quien retira/i), { target: { value: "Juan Pérez" } });
    fireEvent.click(within(form).getByRole("button", { name: "Registrar entrega" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Sí, registrar entrega" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("El equipo aún no está listo para retiro");
    expect(within(list).getByText("Equipo 1")).toBeInTheDocument();
  });
});
