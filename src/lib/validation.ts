/** Validación de datos de contacto (formato Perú). */
import { validatePeruDocument } from "./billing";

export function digitsOnly(value: string) {
  return String(value || "").replace(/\D/g, "");
}

export function validateNombre(value: string): string | null {
  const v = String(value || "").trim();
  if (!v) return "El nombre es obligatorio";
  if (v.length < 2) return "El nombre es demasiado corto";
  if (v.length > 120) return "El nombre es demasiado largo";
  return null;
}

/** DNI: exactamente 8 dígitos. Obligatorio. */
export function validateDni(value: string): string | null {
  const d = digitsOnly(value);
  if (!d) return "El DNI es obligatorio";
  if (!/^\d{8}$/.test(d)) return "El DNI debe tener exactamente 8 dígitos";
  return null;
}

/** Celular: exactamente 9 dígitos. Obligatorio. */
export function validateCelular(value: string): string | null {
  const d = digitsOnly(value);
  if (!d) return "El celular es obligatorio";
  if (!/^\d{9}$/.test(d)) return "El celular debe tener exactamente 9 dígitos";
  return null;
}

/** Email: obligatorio y con formato de correo. */
export function validateEmail(value: string): string | null {
  const v = String(value || "").trim();
  if (!v) return "El email es obligatorio";
  if (!/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(v)) {
    return "El email debe tener formato de correo (ej. nombre@dominio.com)";
  }
  return null;
}

export type ClienteInput = {
  nombre?: string;
  dni?: string;
  tipo_documento?: string;
  numero_documento?: string;
  nombres?: string;
  apellido_paterno?: string;
  apellido_materno?: string;
  nombre_comercial?: string;
  estado_contribuyente?: string;
  condicion_domicilio?: string;
  departamento?: string;
  provincia?: string;
  distrito?: string;
  telefono?: string;
  email?: string;
  direccion?: string;
  notas?: string;
};

export function normalizeClienteFields(data: ClienteInput) {
  const tipoDocumento: "DNI" | "RUC" =
    data.tipo_documento === "RUC" ? "RUC" : "DNI";
  const numeroDocumento = digitsOnly(
    String(data.numero_documento || data.dni || "")
  );
  return {
    nombre: String(data.nombre || "").trim(),
    dni: tipoDocumento === "DNI" ? numeroDocumento : "",
    tipo_documento: tipoDocumento,
    numero_documento: numeroDocumento,
    nombres: String(data.nombres || "").trim(),
    apellido_paterno: String(data.apellido_paterno || "").trim(),
    apellido_materno: String(data.apellido_materno || "").trim(),
    nombre_comercial: String(data.nombre_comercial || "").trim(),
    estado_contribuyente: String(data.estado_contribuyente || "").trim(),
    condicion_domicilio: String(data.condicion_domicilio || "").trim(),
    departamento: String(data.departamento || "").trim(),
    provincia: String(data.provincia || "").trim(),
    distrito: String(data.distrito || "").trim(),
    telefono: digitsOnly(String(data.telefono || "")),
    email: String(data.email || "").trim().toLowerCase(),
    direccion: String(data.direccion || "").trim(),
    notas: String(data.notas || "").trim(),
  };
}

/** Devuelve el primer error o null si todo ok. */
export function validateClienteFields(data: ClienteInput): string | null {
  if (
    data.tipo_documento &&
    data.tipo_documento !== "DNI" &&
    data.tipo_documento !== "RUC"
  ) {
    return "Tipo de documento inválido";
  }
  const n = normalizeClienteFields(data);
  const fiscalFields: [string, number, string][] = [
    [n.nombres, 120, "Nombres"],
    [n.apellido_paterno, 120, "Apellido paterno"],
    [n.apellido_materno, 120, "Apellido materno"],
    [n.nombre_comercial, 160, "Nombre comercial"],
    [n.estado_contribuyente, 80, "Estado del contribuyente"],
    [n.condicion_domicilio, 80, "Condición del domicilio"],
    [n.departamento, 100, "Departamento"],
    [n.provincia, 100, "Provincia"],
    [n.distrito, 100, "Distrito"],
  ];
  const invalidFiscalField = fiscalFields.find(
    ([value, max]) => value.length > max
  );
  if (invalidFiscalField) {
    return `${invalidFiscalField[2]} supera el máximo de ${invalidFiscalField[1]} caracteres`;
  }
  return (
    validateNombre(n.nombre) ||
    validatePeruDocument(n.tipo_documento, n.numero_documento) ||
    validateCelular(n.telefono) ||
    validateEmail(n.email)
  );
}
