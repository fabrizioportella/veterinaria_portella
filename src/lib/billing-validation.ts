import {
  validatePeruDocument,
  type BillingLineInput,
} from "./billing";

export type BillingSubmission = {
  clave_idempotencia: string;
  tipo_comprobante: "boleta" | "factura";
  cliente_id?: number;
  cliente_nombre?: string;
  cliente_tipo_documento?: "DNI" | "RUC" | "SIN_DOCUMENTO";
  cliente_numero_documento?: string;
  cliente_direccion?: string;
  cliente_nombres?: string;
  cliente_apellido_paterno?: string;
  cliente_apellido_materno?: string;
  cliente_nombre_comercial?: string;
  cliente_estado_contribuyente?: string;
  cliente_condicion_domicilio?: string;
  cliente_departamento?: string;
  cliente_provincia?: string;
  cliente_distrito?: string;
  fecha_emision: string;
  detalles: BillingLineInput[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalText(value: unknown, field: string, maxLength: number) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") {
    throw new Error(`${field} debe ser texto`);
  }
  const text = value.trim();
  if (text.length > maxLength) {
    throw new Error(`${field} supera el máximo de ${maxLength} caracteres`);
  }
  return text || undefined;
}

export function parseBillingSubmission(value: unknown): BillingSubmission {
  if (!isRecord(value)) throw new Error("El contenido de la venta no es válido");
  const key = value.clave_idempotencia;
  const type = value.tipo_comprobante;
  const date = value.fecha_emision;
  if (typeof key !== "string" || key.length < 8 || key.length > 100) {
    throw new Error("Clave de operación inválida; vuelve a cargar el formulario");
  }
  if (type !== "boleta" && type !== "factura") {
    throw new Error("Tipo de comprobante inválido");
  }
  if (
    typeof date !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    Number.isNaN(Date.parse(`${date}T00:00:00.000Z`)) ||
    new Date(`${date}T00:00:00.000Z`).toISOString().slice(0, 10) !== date
  ) {
    throw new Error("Fecha de emisión inválida");
  }
  if (!Array.isArray(value.detalles) || value.detalles.length < 1 || value.detalles.length > 100) {
    throw new Error("La venta debe tener entre 1 y 100 conceptos");
  }

  const detalles = value.detalles.map((raw): BillingLineInput => {
    if (!isRecord(raw)) throw new Error("Hay un concepto inválido");
    const itemId = raw.catalogo_item_id;
    const description = typeof raw.concepto === "string" ? raw.concepto.trim() : "";
    const quantity = Number(raw.cantidad);
    const price = Number(raw.precio_unitario);
    const discount = Number(raw.descuento_porcentaje ?? 0);
    const taxBp = Number(raw.igv_bp);
    if (
      (itemId !== undefined && itemId !== null && (!Number.isInteger(itemId) || Number(itemId) <= 0)) ||
      !description ||
      description.length > 200 ||
      !Number.isFinite(quantity) ||
      !Number.isFinite(price) ||
      !Number.isFinite(discount) ||
      !Number.isInteger(taxBp)
    ) {
      throw new Error("Hay un concepto con datos incompletos o inválidos");
    }
    const kind =
      raw.tipo_item === "servicio" || raw.tipo_item === "producto"
        ? raw.tipo_item
        : "manual";
    return {
      catalogo_item_id: itemId == null ? null : Number(itemId),
      concepto: description,
      tipo_item: kind,
      cantidad: quantity,
      precio_unitario: price,
      descuento_porcentaje: discount,
      igv_bp: taxBp,
    };
  });

  const clientId = value.cliente_id;
  if (clientId !== undefined && clientId !== null && (!Number.isInteger(clientId) || Number(clientId) <= 0)) {
    throw new Error("Cliente inválido");
  }
  const docType = value.cliente_tipo_documento;
  const normalizedDocType =
    docType === "DNI" || docType === "RUC" || docType === "SIN_DOCUMENTO"
      ? docType
      : "SIN_DOCUMENTO";
  const docNumber =
    typeof value.cliente_numero_documento === "string"
      ? value.cliente_numero_documento.replace(/\D/g, "")
      : "";
  if (normalizedDocType !== "SIN_DOCUMENTO") {
    const validationError = validatePeruDocument(normalizedDocType, docNumber);
    if (validationError) throw new Error(validationError);
  }
  if (type === "factura" && (normalizedDocType !== "RUC" || docNumber.length !== 11)) {
    throw new Error("La factura requiere el RUC del cliente");
  }
  const customerName =
    typeof value.cliente_nombre === "string" ? value.cliente_nombre.trim() : "";
  if (!clientId && !customerName) {
    throw new Error("Selecciona un cliente o indica su nombre");
  }
  if (customerName.length > 120) {
    throw new Error("El nombre o razón social no puede superar 120 caracteres");
  }

  return {
    clave_idempotencia: key,
    tipo_comprobante: type,
    cliente_id: clientId == null ? undefined : Number(clientId),
    cliente_nombre: typeof value.cliente_nombre === "string" ? value.cliente_nombre.trim() : undefined,
    cliente_tipo_documento: normalizedDocType,
    cliente_numero_documento: docNumber || undefined,
    cliente_direccion: optionalText(value.cliente_direccion, "La dirección", 250),
    cliente_nombres: optionalText(value.cliente_nombres, "Los nombres", 120),
    cliente_apellido_paterno: optionalText(value.cliente_apellido_paterno, "El apellido paterno", 120),
    cliente_apellido_materno: optionalText(value.cliente_apellido_materno, "El apellido materno", 120),
    cliente_nombre_comercial: optionalText(value.cliente_nombre_comercial, "El nombre comercial", 160),
    cliente_estado_contribuyente: optionalText(value.cliente_estado_contribuyente, "El estado del contribuyente", 80),
    cliente_condicion_domicilio: optionalText(value.cliente_condicion_domicilio, "La condición del domicilio", 80),
    cliente_departamento: optionalText(value.cliente_departamento, "El departamento", 100),
    cliente_provincia: optionalText(value.cliente_provincia, "La provincia", 100),
    cliente_distrito: optionalText(value.cliente_distrito, "El distrito", 100),
    fecha_emision: date,
    detalles,
  };
}
