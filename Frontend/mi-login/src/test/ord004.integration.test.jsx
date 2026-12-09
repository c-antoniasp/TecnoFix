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

const NEXT_STATUSES = {
  RECEIVED: ["IN_DIAGNOSIS"],
  IN_DIAGNOSIS: ["QUOTED"],
  QUOTED: [],
  IN_REPAIR: ["READY_FOR_PICKUP"],
  READY_FOR_PICKUP: ["DELIVERED"],
  DELIVERED: [],
  REJECTED: ["DELIVERED"],
};

// Backend falso: replica el contrato de ORD-004 en memoria, sin red ni base de datos.
function createBackend({ failStatus = false } = {}) {
  const orders = [
    {
      orderId: 3004,
      orderNumber: 3004,
      clientId: 1,
      clientName: "Cliente Prueba",
      equipmentType: "Notebook",
      brandModel: "Lenovo ThinkPad",
      status: "IN_REPAIR",
      receivedAt: "2026-11-09T10:00:00",
      allowedNextStatuses: [...NEXT_STATUSES.IN_REPAIR],
    },
    {
      orderId: 3006,
      orderNumber: 3006,
      clientId: 1,
      clientName: "Cliente Prueba",
      equipmentType: "Impresora",
      brandModel: "HP LaserJet",
      status: "DELIVERED",
      receivedAt: "2026-11-08T09:00:00",
      allowedNextStatuses: [],
    },
  ];

  const logs = {
    3004: [
      {
        logId: 2,
        orderId: 3004,
        userId: 3,
        responsibleName: "Técnico Prueba",
        status: "IN_REPAIR",
        comment: "Repuesto instalado.",
        createdAt: "2026-11-10T15:30:00",
      },
      {
        logId: 1,
        orderId: 3004,
        userId: 3,
        responsibleName: "Técnico Prueba",
        status: "RECEIVED",
        comment: "Equipo recibido.",
        createdAt: "2026-11-09T10:00:00",
      },
    ],
  };

  const calls = [];

  const fetchMock = vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();

    calls.push({ url, method, headers: options.headers, body: options.body });

    if (!url.startsWith(API)) return json({ message: "URL inesperada" }, 404);

    if (method === "GET" && url.endsWith("/orders/diagnosis")) {
      return json([]);
    }

    if (method === "GET" && url.endsWith("/api/technician/orders")) {
      return json(orders);
    }

    const logsMatch = url.match(/\/orders\/(\d+)\/logs$/);
    if (method === "GET" && logsMatch) {
      return json(logs[Number(logsMatch[1])] ?? []);
    }

    const statusMatch = url.match(/\/orders\/(\d+)\/status$/);
    if (method === "PATCH" && statusMatch) {
      if (failStatus) {
        return json({ message: "La transición de estado no es válida" }, 400);
      }

      const order = orders.find(
        (item) => item.orderId === Number(statusMatch[1])
      );
      if (!order) return json({ message: "La orden de reparación no existe" }, 400);

      const body = JSON.parse(options.body || "{}");
      order.status = body.status;
      order.allowedNextStatuses = [...(NEXT_STATUSES[body.status] ?? [])];

      logs[order.orderId] = [
        {
          logId: 99,
          orderId: order.orderId,
          userId: 3,
          responsibleName: "Técnico Prueba",
          status: body.status,
          comment: body.comment,
          createdAt: "2026-11-10T16:00:00",
        },
        ...(logs[order.orderId] ?? []),
      ];

      return json({
        message: "Estado de la orden actualizado exitosamente.",
        status: body.status,
        clientNotified: false,
        notificationChannel: "OUTBOX",
        notificationDetail:
          "SMTP no configurado. El PDF y el mensaje se guardaron en outbox.",
        pdfFileName: `bitacora-orden-${order.orderNumber}.pdf`,
      });
    }

    return json({ message: `Mock no implementado: ${method} ${url}` }, 404);
  });

  return { orders, logs, calls, fetchMock };
}

async function openStatusScreen(user) {
  const { container } = render(<App />);

  // Igual que en ORD-002: en jsdom el click no dispara el submit del login.
  fireEvent.submit(container.querySelector("form"));

  await screen.findByRole("heading", { name: /diagnóstico y presupuesto/i });
  await user.click(
    screen.getByRole("button", { name: /actualizar estado/i })
  );

  return container;
}

describe("ORD-004 en el frontend", () => {
  it("actualiza el estado con doble confirmación y muestra el aviso al cliente", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);

    const container = await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3004/i });
    expect(within(row).getByText("Cliente Prueba")).toBeInTheDocument();
    expect(within(row).getByText("En reparación")).toBeInTheDocument();

    const listCall = backend.calls.find(
      (call) =>
        call.method === "GET" && call.url === `${API}/api/technician/orders`
    );
    expect(listCall.headers.Authorization).toMatch(/^Bearer /);

    // Seleccionar la orden carga su bitácora.
    await user.click(
      within(row).getByRole("button", { name: /^actualizar$/i })
    );

    expect(await screen.findByText("Repuesto instalado.")).toBeInTheDocument();
    expect(
      screen.getByLabelText(/nuevo estado/i)
    ).toHaveValue("READY_FOR_PICKUP");

    await user.type(
      screen.getByLabelText(/comentario del avance/i),
      "Equipo listo para retiro."
    );

    const form = container.querySelector("form");
    await user.click(
      within(form).getByRole("button", { name: /^actualizar estado$/i })
    );

    // El cambio de estado exige doble confirmación.
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(/#3004/);
    expect(dialog).toHaveTextContent(/lista para retiro/i);
    expect(dialog).toHaveTextContent(/correo con la bitácora/i);
    expect(dialog).toHaveTextContent(/no se puede deshacer/i);

    await user.click(
      within(dialog).getByRole("button", { name: /sí, actualizar estado/i })
    );

    const patchCall = backend.calls.find((call) => call.method === "PATCH");
    expect(patchCall.url).toBe(`${API}/api/technician/orders/3004/status`);
    expect(JSON.parse(patchCall.body)).toEqual({
      status: "READY_FOR_PICKUP",
      comment: "Equipo listo para retiro.",
    });

    const success = await screen.findByRole("status");
    expect(success).toHaveTextContent(
      "Estado de la orden actualizado exitosamente."
    );
    expect(success).toHaveTextContent(/SMTP no está configurado/i);
    expect(success).toHaveTextContent(
      "PDF: bitacora-orden-3004.pdf"
    );

    await waitFor(() => {
      expect(within(row).getByText("Lista para retiro")).toBeInTheDocument();
    });
    expect(await screen.findByText("Equipo listo para retiro.")).toBeInTheDocument();
  });

  it("permite ampliar y reducir la bitácora", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);

    await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3004/i });
    await user.click(
      within(row).getByRole("button", { name: /^actualizar$/i })
    );

    await screen.findByText("Repuesto instalado.");

    const expandButton = screen.getByRole("button", {
      name: /ampliar la bitácora/i,
    });
    expect(expandButton).toHaveAttribute("aria-expanded", "false");

    await user.click(expandButton);

    const collapseButton = screen.getByRole("button", {
      name: /reducir la bitácora/i,
    });
    expect(collapseButton).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Repuesto instalado.")).toBeInTheDocument();

    await user.click(collapseButton);

    expect(
      screen.getByRole("button", { name: /ampliar la bitácora/i })
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("exige el comentario del avance antes de pedir confirmación", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);

    const container = await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3004/i });
    await user.click(
      within(row).getByRole("button", { name: /^actualizar$/i })
    );

    const form = container.querySelector("form");
    await user.click(
      within(form).getByRole("button", { name: /^actualizar estado$/i })
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Debe ingresar un comentario del avance"
    );
    expect(backend.calls.some((call) => call.method === "PATCH")).toBe(false);
  });

  it("no actualiza el estado si se cancela la confirmación", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);

    const container = await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3004/i });
    await user.click(
      within(row).getByRole("button", { name: /^actualizar$/i })
    );

    await user.type(
      screen.getByLabelText(/comentario del avance/i),
      "Equipo listo para retiro."
    );

    const form = container.querySelector("form");
    await user.click(
      within(form).getByRole("button", { name: /^actualizar estado$/i })
    );

    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /^cancelar$/i })
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(backend.calls.some((call) => call.method === "PATCH")).toBe(false);
    expect(within(row).getByText("En reparación")).toBeInTheDocument();
    expect(
      screen.getByLabelText(/comentario del avance/i)
    ).toHaveValue("Equipo listo para retiro.");
  });

  it("mantiene el estado si el backend rechaza la transición", async () => {
    const user = userEvent.setup();
    const backend = createBackend({ failStatus: true });
    vi.stubGlobal("fetch", backend.fetchMock);

    const container = await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3004/i });
    await user.click(
      within(row).getByRole("button", { name: /^actualizar$/i })
    );

    await user.type(
      screen.getByLabelText(/comentario del avance/i),
      "Equipo listo para retiro."
    );

    const form = container.querySelector("form");
    await user.click(
      within(form).getByRole("button", { name: /^actualizar estado$/i })
    );

    const dialog = await screen.findByRole("dialog");
    await user.click(
      within(dialog).getByRole("button", { name: /sí, actualizar estado/i })
    );

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La transición de estado no es válida"
    );
    expect(within(row).getByText("En reparación")).toBeInTheDocument();
    expect(backend.orders[0].status).toBe("IN_REPAIR");
  });

  it("no permite modificar una orden entregada", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);

    await openStatusScreen(user);

    const row = await screen.findByRole("row", { name: /#3006/i });
    await user.click(
      within(row).getByRole("button", { name: /ver bitácora/i })
    );

    expect(
      await screen.findByText("Sin transiciones disponibles")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "La orden ya fue entregada y no puede modificarse."
      )
    ).toBeInTheDocument();

    const form = document.querySelector("form");
    expect(
      within(form).queryByRole("button", { name: /^actualizar estado$/i })
    ).not.toBeInTheDocument();
  });
});
