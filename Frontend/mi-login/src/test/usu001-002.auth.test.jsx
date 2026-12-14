import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

const API = "http://localhost:5032/api";

// Backend falso para login y registro: guarda las llamadas y responde según la ruta.
function createBackend({ loginResponse, registerResponse } = {}) {
  const calls = [];
  const fetchMock = vi.fn(async (input, options = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const method = (options.method || "GET").toUpperCase();
    calls.push({ url, method, body: options.body ? JSON.parse(options.body) : null });

    if (method === "POST" && url === `${API}/auth/login`) {
      return loginResponse ?? Response.json({ name: "Juan Pérez", email: "juan@correo.cl", role: "CLIENT" });
    }
    if (method === "POST" && url === `${API}/client/register`) {
      return registerResponse ?? Response.json({
        success: true,
        message: "Cliente registrado exitosamente. Se ha enviado una contraseña temporal a su correo electrónico.",
      });
    }
    return Response.json([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

function submitLogin(container, email, password) {
  fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: email } });
  fireEvent.change(container.querySelector("#password"), { target: { value: password } });
  // En jsdom el click del submit del login no dispara el evento submit.
  fireEvent.submit(container.querySelector("form"));
}

function fillRegistration(values) {
  const fields = { nombre: "Juan Pérez Soto", correo: "juan@correo.cl", rut: "12345670k", telefono: "+56912345678", ...values };
  for (const [id, value] of Object.entries(fields)) {
    fireEvent.change(document.getElementById(id), { target: { value } });
  }
}

async function openRegistration() {
  render(<App />);
  fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));
  await screen.findByRole("heading", { name: "Crea tu cuenta" });
}

const loginCalls = (calls) => calls.filter((call) => call.url.endsWith("/auth/login"));
const registerCalls = (calls) => calls.filter((call) => call.url.endsWith("/client/register"));

describe("USU-001: iniciar sesión", () => {
  it.each([
    ["", "Clave1234", "Debe completar el campo Correo electrónico"],
    ["juan@correo.cl", "", "Debe completar el campo Contraseña"],
    ["juan.correo.cl", "Clave1234", "El correo electrónico no tiene un formato válido"],
  ])("valida «%s» / «%s» sin llamar al backend", async (email, password, message) => {
    const calls = createBackend();
    const { container } = render(<App />);

    submitLogin(container, email, password);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(loginCalls(calls)).toHaveLength(0);
  });

  it("muestra el mensaje del backend cuando las credenciales son incorrectas", async () => {
    const calls = createBackend({
      loginResponse: Response.json({ message: "Correo electrónico o contraseña incorrectos" }, { status: 401 }),
    });
    const { container } = render(<App />);

    submitLogin(container, "  juan@correo.cl ", "Incorrecta1");

    expect(await screen.findByText("Correo electrónico o contraseña incorrectos")).toBeInTheDocument();
    expect(loginCalls(calls)[0].body).toEqual({ email: "juan@correo.cl", password: "Incorrecta1" });
    expect(screen.getByRole("button", { name: "Iniciar sesión" })).toBeEnabled();
  });

  it("entra al sistema con credenciales correctas y muestra el menú del rol (NF02)", async () => {
    createBackend();
    const { container } = render(<App />);

    submitLogin(container, "juan@correo.cl", "Clave1234");

    expect(await screen.findByRole("heading", { name: "Mis órdenes" })).toBeInTheDocument();
    const nav = screen.getByRole("navigation", { name: "Navegación del dashboard" });
    expect(within(nav).queryByRole("button", { name: /estadísticas/i })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: /técnicos/i })).not.toBeInTheDocument();
  });

  it("cerrar sesión vuelve al login", async () => {
    const calls = createBackend();
    const { container } = render(<App />);
    submitLogin(container, "juan@correo.cl", "Clave1234");
    await screen.findByRole("heading", { name: "Mis órdenes" });

    fireEvent.click(screen.getByRole("button", { name: "Cerrar sesión" }));

    expect(await screen.findByRole("button", { name: "Iniciar sesión" })).toBeInTheDocument();
    expect(calls.some((call) => call.url.endsWith("/auth/logout"))).toBe(true);
  });
});

describe("USU-002: registrar cliente", () => {
  it.each([
    ["nombre", "Debe completar el campo Nombre y apellidos"],
    ["correo", "Debe completar el campo Correo electrónico"],
    ["rut", "Debe completar el campo RUT"],
    ["telefono", "Debe completar el campo Teléfono de contacto"],
  ])("exige el campo %s", async (field, message) => {
    const calls = createBackend();
    await openRegistration();

    fillRegistration({ [field]: "   " });
    fireEvent.click(screen.getByRole("button", { name: "Registrar cliente" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(registerCalls(calls)).toHaveLength(0);
  });

  it.each([
    [{ correo: "juan.correo.cl" }, "El correo electrónico no tiene un formato válido"],
    [{ rut: "12.345.670-K" }, "El RUT debe ingresarse sin puntos ni guion (ej.: 12345670K)"],
    [{ rut: "123456701" }, "El RUT ingresado no es válido según el algoritmo de verificación"],
  ])("rechaza %o", async (values, message) => {
    const calls = createBackend();
    await openRegistration();

    fillRegistration(values);
    fireEvent.click(screen.getByRole("button", { name: "Registrar cliente" }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(registerCalls(calls)).toHaveLength(0);
  });

  it("pide confirmación y no registra si se cancela (NF01)", async () => {
    const calls = createBackend();
    await openRegistration();

    fillRegistration();
    fireEvent.click(screen.getByRole("button", { name: "Registrar cliente" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(within(dialog).getByText("¿Está seguro?")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Cancelar" }));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(registerCalls(calls)).toHaveLength(0);
  });

  it("registra con el RUT en mayúsculas y muestra el mensaje de éxito", async () => {
    const calls = createBackend();
    await openRegistration();

    fillRegistration({ nombre: "  Juan Pérez Soto  " });
    fireEvent.click(screen.getByRole("button", { name: "Registrar cliente" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Sí, registrar" }));

    expect(await screen.findByText(/Cliente registrado exitosamente/)).toBeInTheDocument();
    expect(registerCalls(calls)[0].body).toEqual({
      nombre: "Juan Pérez Soto",
      correo: "juan@correo.cl",
      rut: "12345670K",
      telefono: "+56912345678",
    });
  });

  it("muestra el mensaje del backend si el correo ya está registrado", async () => {
    createBackend({
      registerResponse: Response.json(
        { success: false, message: "El correo electrónico ingresado ya se encuentra registrado" },
        { status: 400 }
      ),
    });
    await openRegistration();

    fillRegistration();
    fireEvent.click(screen.getByRole("button", { name: "Registrar cliente" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Sí, registrar" }));

    expect(await screen.findByText("El correo electrónico ingresado ya se encuentra registrado")).toBeInTheDocument();
  });
});
