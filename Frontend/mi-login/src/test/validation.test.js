import { describe, expect, it } from "vitest";
import {
  isValidEmail,
  isValidPersonName,
  isValidRutChecksum,
  isValidRutFormat,
  requiredFieldMessage,
  VALIDATION_MESSAGES,
} from "../utils/validation";

// Las validaciones del frontend replican las del backend (ClientService y TechnicianService).
// Los RUT de prueba son los mismos de ClientRegistrationTests.cs: si una de las dos
// implementaciones cambia, alguno de los dos lados falla.
describe("validaciones compartidas con el backend", () => {
  it("usa los textos exactos del ERS", () => {
    expect(requiredFieldMessage("Teléfono de contacto")).toBe("Debe completar el campo Teléfono de contacto");
    expect(VALIDATION_MESSAGES.invalidEmail).toBe("El correo electrónico no tiene un formato válido");
    expect(VALIDATION_MESSAGES.invalidRutFormat).toBe("El RUT debe ingresarse sin puntos ni guion (ej.: 12345670K)");
    expect(VALIDATION_MESSAGES.invalidName).toBe("El nombre solo puede contener letras y espacios");
  });

  it.each([
    ["usuario@correo.cl", true],
    ["nombre.apellido@empresa.com", true],
    ["usuario@correo", false],
    ["usuario.correo.cl", false],
    ["usuario @correo.cl", false],
    ["", false],
  ])("correo %s → válido: %s", (email, valid) => {
    expect(isValidEmail(email)).toBe(valid);
  });

  it.each([
    ["12345670K", true],
    ["12345670k", true],
    ["10000009", true],
    ["12.345.670-K", false],
    ["12345670-K", false],
    ["1234K", false],
    ["1234567890K", false],
    ["12345A70K", false],
  ])("formato de RUT %s → válido: %s", (rut, valid) => {
    expect(isValidRutFormat(rut)).toBe(valid);
  });

  it.each([
    ["12345670K", true],
    ["12345670k", true],
    ["111111111", true],
    ["10000009", true],
    ["123456701", false],
    ["10000008", false],
    ["1234567", false],
  ])("dígito verificador de %s → válido: %s", (rut, valid) => {
    expect(isValidRutChecksum(rut)).toBe(valid);
  });

  it.each([
    ["María José Núñez", true],
    ["Ana", true],
    ["Ana123", false],
    ["Ana-María", false],
  ])("nombre %s → válido: %s", (name, valid) => {
    expect(isValidPersonName(name)).toBe(valid);
  });
});
