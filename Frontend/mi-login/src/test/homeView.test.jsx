import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

const API = "http://localhost:5032/api";

// Backend mínimo: responde el login con el rol pedido y listas vacías para lo demás.
function stubBackend(role) {
  vi.stubGlobal("fetch", vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();
    if (method === "POST" && url === `${API}/auth/login`) {
      return Response.json({ name: "Usuario Prueba", email: "usuario@tecnofix.cl", role });
    }
    if (url.includes("/statistics/orders?")) {
      return Response.json({ message: "No existen órdenes registradas en el rango de fechas seleccionado" }, { status: 404 });
    }
    return Response.json([]);
  }));
}

function login() {
  const { container } = render(<App />);
  fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "usuario@tecnofix.cl" } });
  fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
  fireEvent.submit(container.querySelector("form"));
}

function menuItems() {
  const nav = screen.getByRole("navigation", { name: "Navegación del dashboard" });
  return within(nav).getAllByRole("button").map((button) => button.title.replace(/^Ir a /, ""));
}

// Cada rol parte en una pantalla del ERS y su menú muestra solo sus secciones (NF01, NF02).
describe("pantalla de inicio según el rol", () => {
  it("el administrador parte en Estadísticas", async () => {
    stubBackend("ADMIN");
    login();

    expect(await screen.findByRole("heading", { name: "Estadísticas de órdenes" })).toBeInTheDocument();
    expect(menuItems()).toEqual(["Estadísticas", "Órdenes", "Entregas", "Técnicos", "Tipos de equipo"]);
  });

  it("el técnico parte en Órdenes", async () => {
    stubBackend("TECHNICIAN");
    login();

    expect(await screen.findByRole("heading", { name: "Registrar orden de reparación" })).toBeInTheDocument();
    expect(menuItems()).toEqual(["Órdenes", "Diagnóstico", "Estado de órdenes", "Entregas"]);
  });

  it("el cliente parte en sus órdenes", async () => {
    stubBackend("CLIENT");
    login();

    expect(await screen.findByRole("heading", { name: "Mis órdenes" })).toBeInTheDocument();
    expect(menuItems()).toEqual(["Órdenes"]);
  });

  it("«Volver al inicio» desde Mis datos lleva a la pantalla de inicio del rol", async () => {
    stubBackend("TECHNICIAN");
    login();
    await screen.findByRole("heading", { name: "Registrar orden de reparación" });

    fireEvent.click(screen.getByRole("button", { name: /mis datos/i }));
    fireEvent.click(await screen.findByRole("button", { name: /volver al inicio/i }));

    expect(await screen.findByRole("heading", { name: "Registrar orden de reparación" })).toBeInTheDocument();
  });
});
