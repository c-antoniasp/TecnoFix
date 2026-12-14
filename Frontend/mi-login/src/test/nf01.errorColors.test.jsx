import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "../App";

// NF01: «Todos los mensajes de errores correspondientes se deben desplegar en color #f56558».
const NF01_COLOR = "#f56558";

// Hojas de estilo de las pantallas, como texto, para revisar sus reglas de error.
// Se leen del disco porque Vitest no procesa el CSS de los componentes.
/* global __dirname -- Vitest define __dirname al ejecutar los tests. */
const componentsDir = resolve(__dirname, "../components");
const stylesheets = Object.fromEntries(
  readdirSync(componentsDir)
    .filter((file) => file.endsWith(".css"))
    .map((file) => [file, readFileSync(join(componentsDir, file), "utf8")])
);

// Devuelve las reglas «selector { declaraciones }» de una hoja (también las que están dentro de @media).
function cssRules(css) {
  return [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
    selector: selector.trim(),
    declarations: Object.fromEntries(
      body.split(";").map((part) => part.split(":").map((value) => value.trim())).filter(([name, value]) => name && value)
    ),
  }));
}

const allRules = Object.entries(stylesheets).flatMap(([file, css]) =>
  cssRules(css).map((rule) => ({ file, ...rule }))
);

describe("NF01: color de los mensajes de error", () => {
  it("encuentra las hojas de estilo de las pantallas", () => {
    expect(Object.keys(stylesheets).length).toBeGreaterThan(5);
  });

  it("las clases de error de las hojas de estilo usan #f56558", () => {
    const errorRules = allRules.filter((rule) => /Error\b/.test(rule.selector) && rule.declarations.color);

    expect(errorRules.length).toBeGreaterThan(0);
    for (const rule of errorRules) {
      expect({ file: rule.file, selector: rule.selector, color: rule.declarations.color.toLowerCase() })
        .toEqual({ file: rule.file, selector: rule.selector, color: NF01_COLOR });
    }
  });

  it("los campos marcados como inválidos usan el borde #f56558", () => {
    const invalidRules = allRules.filter((rule) => rule.selector.includes('[aria-invalid="true"]') && rule.declarations["border-color"]);

    expect(invalidRules.length).toBeGreaterThan(0);
    for (const rule of invalidRules) {
      expect({ file: rule.file, selector: rule.selector, borderColor: rule.declarations["border-color"].toLowerCase() })
        .toEqual({ file: rule.file, selector: rule.selector, borderColor: NF01_COLOR });
    }
  });

  it("el error de credenciales del login se muestra en #f56558", async () => {
    vi.stubGlobal("fetch", vi.fn(async () =>
      Response.json({ message: "Correo electrónico o contraseña incorrectos" }, { status: 401 })));
    const { container } = render(<App />);

    fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "usuario@correo.cl" } });
    fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
    fireEvent.submit(container.querySelector("form"));

    expect(await screen.findByText("Correo electrónico o contraseña incorrectos")).toHaveStyle({ color: NF01_COLOR });
  });

  it("el aviso de sesión vencida en el login se muestra en #f56558", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input, options = {}) => {
      const url = typeof input === "string" ? input : input.url;
      if ((options.method || "GET") === "POST" && url.endsWith("/auth/login")) {
        return Response.json({ name: "Usuario Prueba", email: "usuario@correo.cl", role: "CLIENT" });
      }
      return Response.json({ message: "Debe iniciar sesión para realizar esta acción." }, { status: 401 });
    }));
    const { container } = render(<App />);

    fireEvent.change(screen.getByLabelText(/correo electrónico/i), { target: { value: "usuario@correo.cl" } });
    fireEvent.change(container.querySelector("#password"), { target: { value: "Clave1234" } });
    fireEvent.submit(container.querySelector("form"));

    expect(await screen.findByText("Su sesión expiró. Inicie sesión nuevamente.")).toHaveStyle({ color: NF01_COLOR });
  });

  it("los errores del registro de cliente se muestran en #f56558", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "Crear cuenta" }));
    fireEvent.click(await screen.findByRole("button", { name: "Registrar cliente" }));

    const message = await screen.findByText("Debe completar el campo Nombre y apellidos");
    expect(message.closest("div")).toHaveStyle({ color: NF01_COLOR });
  });
});
