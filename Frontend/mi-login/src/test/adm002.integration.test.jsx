import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";

const API = "http://localhost:5032";

const money = new Intl.NumberFormat("es-CL", {
  style: "currency",
  currency: "CLP",
  maximumFractionDigits: 0,
});

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const statistics = {
  startDate: "2026-11-01",
  endDate: "2026-11-30",
  totalOrders: 5,
  ordersByStatus: [
    { status: "RECEIVED", label: "Recibida", count: 1 },
    { status: "IN_DIAGNOSIS", label: "En diagnóstico", count: 0 },
    { status: "QUOTED", label: "Presupuestada", count: 0 },
    { status: "IN_REPAIR", label: "En reparación", count: 1 },
    { status: "READY_FOR_PICKUP", label: "Lista para retiro", count: 0 },
    { status: "DELIVERED", label: "Entregada", count: 2 },
    { status: "REJECTED", label: "Rechazada", count: 1 },
  ],
  ordersByTechnician: [
    { technicianId: "a", technicianName: "Ana Rojas", count: 3 },
    { technicianId: null, technicianName: "Sin técnico asignado", count: 2 },
  ],
  approvedBudgets: 2,
  rejectedBudgets: 2,
  deliveredOrders: 2,
  averageAttentionDays: 3.5,
  totalBilled: 15000,
};

// Backend falso: replica el contrato de ADM-002 en memoria, sin red ni base de datos.
function createBackend({ statisticsStatus = 200, statisticsBody = statistics } = {}) {
  const calls = [];

  const fetchMock = vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();
    calls.push({ url, method, credentials: options.credentials });

    if (method === "POST" && url === `${API}/api/auth/login`) {
      return json({ name: "Antonio Barraza", email: "admin@tecnofix.cl", role: "ADMIN" });
    }

    if (method === "GET" && url.startsWith(`${API}/api/statistics/orders/pdf?`)) {
      return new Response(new Blob(["%PDF-1.7"], { type: "application/pdf" }), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": "attachment; filename=estadisticas_2026-11-01_2026-11-30.pdf; filename*=UTF-8''estadisticas_2026-11-01_2026-11-30.pdf",
        },
      });
    }

    if (method === "GET" && url.startsWith(`${API}/api/statistics/orders?`)) {
      return json(statisticsBody, statisticsStatus);
    }

    return json({ message: `Mock no implementado: ${method} ${url}` }, 404);
  });

  return { calls, fetchMock };
}

// Inicia sesión como administrador con el formulario real y entra a «Estadísticas».
// La pantalla consulta el mes actual al abrirse; se espera a que esa consulta termine.
async function loginAsAdmin({ waitForInitialQuery = true } = {}) {
  const { container } = render(<App />);

  fireEvent.change(screen.getByLabelText(/correo electrónico/i), {
    target: { value: "admin@tecnofix.cl" },
  });
  fireEvent.change(container.querySelector("#password"), {
    target: { value: "Clave1234" },
  });
  // En jsdom el click del submit del login no dispara el evento submit.
  fireEvent.submit(container.querySelector("form"));

  fireEvent.click(await screen.findByRole("button", { name: /estadísticas/i }));
  await screen.findByRole("heading", { name: "Estadísticas de órdenes" });
  if (waitForInitialQuery) {
    await waitFor(() => expect(screen.getByRole("button", { name: "Consultar" })).toBeEnabled());
  }
}

const statisticsCalls = (calls) => calls.filter((call) => call.url.includes("/statistics/orders?"));

function fillRange(start, end) {
  fireEvent.change(screen.getByLabelText("Fecha de inicio"), { target: { value: start } });
  fireEvent.change(screen.getByLabelText("Fecha de término"), { target: { value: end } });
}

describe("ADM-002 en el frontend", () => {
  // Se fija «hoy» en el 15-11-2026 para que el rango inicial sea predecible.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 15, 10, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("consulta el mes actual al abrir la pantalla", async () => {
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    await loginAsAdmin();

    expect(screen.getByLabelText("Fecha de inicio")).toHaveValue("2026-11-01");
    expect(screen.getByLabelText("Fecha de término")).toHaveValue("2026-11-15");
    const calls = statisticsCalls(backend.calls);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`${API}/api/statistics/orders?startDate=2026-11-01&endDate=2026-11-15`);
    expect(await screen.findByRole("region", { name: "Resultado de la consulta" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeEnabled();
  });

  it("valida las fechas antes de consultar al backend", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    await loginAsAdmin();

    fillRange("", "");
    await user.click(screen.getByRole("button", { name: "Consultar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Debe completar el campo Fecha de inicio");

    fireEvent.change(screen.getByLabelText("Fecha de inicio"), { target: { value: "2026-11-01" } });
    await user.click(screen.getByRole("button", { name: "Consultar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Debe completar el campo Fecha de término");

    fillRange("2026-12-01", "2026-11-30");
    await user.click(screen.getByRole("button", { name: "Consultar" }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "La fecha de inicio no puede ser posterior a la fecha de término"
    );

    // Solo la consulta automática del mes actual llegó al backend.
    expect(statisticsCalls(backend.calls)).toHaveLength(1);
  });

  it("muestra el resultado de la consulta y exporta el PDF", async () => {
    const user = userEvent.setup();
    const backend = createBackend();
    vi.stubGlobal("fetch", backend.fetchMock);
    const createObjectURL = vi.fn(() => "blob:estadisticas");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    await loginAsAdmin();

    fillRange("2026-11-01", "2026-11-30");
    await user.click(screen.getByRole("button", { name: "Consultar" }));
    await waitFor(() => expect(statisticsCalls(backend.calls)).toHaveLength(2));

    const result = await screen.findByRole("region", { name: "Resultado de la consulta" });
    const queryCall = statisticsCalls(backend.calls).at(-1);
    expect(queryCall.url).toBe(`${API}/api/statistics/orders?startDate=2026-11-01&endDate=2026-11-30`);
    expect(queryCall.credentials).toBe("include");

    expect(within(result).getByText("Órdenes recibidas entre el 01-11-2026 y el 30-11-2026")).toBeInTheDocument();
    expect(within(result).getByText("3,5 días")).toBeInTheDocument();
    expect(within(result).getByText(money.format(15000))).toBeInTheDocument();
    expect(within(result).getByText("2 órdenes entregadas")).toBeInTheDocument();

    const statusTable = within(result).getByRole("table", { name: /órdenes por estado/i });
    expect(within(statusTable).getByRole("row", { name: /entregada 2/i })).toBeInTheDocument();
    const techTable = within(result).getByRole("table", { name: /técnico responsable/i });
    expect(within(techTable).getByRole("row", { name: /sin técnico asignado 2/i })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));

    const pdfCall = backend.calls.find((call) => call.url.includes("/statistics/orders/pdf?"));
    expect(pdfCall.url).toBe(`${API}/api/statistics/orders/pdf?startDate=2026-11-01&endDate=2026-11-30`);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0].download).toBe("estadisticas_2026-11-01_2026-11-30.pdf");
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:estadisticas");
    click.mockRestore();
  });

  it("muestra el mensaje del backend cuando no hay órdenes en el rango", async () => {
    const user = userEvent.setup();
    const message = "No existen órdenes registradas en el rango de fechas seleccionado";
    const backend = createBackend({ statisticsStatus: 404, statisticsBody: { message } });
    vi.stubGlobal("fetch", backend.fetchMock);
    await loginAsAdmin();

    fillRange("2027-01-01", "2027-01-31");
    await user.click(screen.getByRole("button", { name: "Consultar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.queryByRole("region", { name: "Resultado de la consulta" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Exportar PDF" })).toBeDisabled();
  });

  it("vuelve al login si la sesión expiró", async () => {
    const backend = createBackend({ statisticsStatus: 401, statisticsBody: { message: "Debe iniciar sesión para realizar esta acción." } });
    vi.stubGlobal("fetch", backend.fetchMock);
    // La consulta automática del mes actual ya detecta la sesión vencida.
    await loginAsAdmin({ waitForInitialQuery: false });

    expect(await screen.findByText("Su sesión expiró. Inicie sesión nuevamente.")).toBeInTheDocument();
    expect(screen.getByLabelText(/correo electrónico/i)).toBeInTheDocument();
  });
});
