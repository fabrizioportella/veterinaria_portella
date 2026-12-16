export type CustomerLookupResult = {
  tipo_documento: "DNI" | "RUC";
  numero_documento: string;
  nombre: string;
  nombres?: string;
  apellido_paterno?: string;
  apellido_materno?: string;
  nombre_comercial?: string;
  direccion?: string;
  estado_contribuyente?: string;
  condicion_domicilio?: string;
  departamento?: string;
  provincia?: string;
  distrito?: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function lookupCustomerDocument(
  type: "DNI" | "RUC",
  number: string
): Promise<CustomerLookupResult | null> {
  const configuredEndpoint = process.env.CUSTOMER_LOOKUP_URL?.trim();
  if (!configuredEndpoint) return null;

  const endpoint = new URL(configuredEndpoint);
  if (endpoint.protocol !== "https:") {
    throw new Error("CUSTOMER_LOOKUP_URL debe usar HTTPS");
  }
  endpoint.searchParams.set("documentType", type);
  endpoint.searchParams.set("documentNumber", number);

  const headers = new Headers({ Accept: "application/json" });
  const apiKey = process.env.CUSTOMER_LOOKUP_API_KEY;
  if (apiKey) headers.set("Authorization", `Bearer ${apiKey}`);

  const response = await fetch(endpoint, {
    headers,
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`La fuente de consulta respondió HTTP ${response.status}`);
  }
  const value: unknown = await response.json();
  if (!isRecord(value)) {
    throw new Error("La respuesta de la fuente de consulta no tiene el formato esperado");
  }
  const result = value;
  const returnedType = result.tipo_documento;
  const returnedNumber =
    typeof result.numero_documento === "string"
      ? result.numero_documento.replace(/\D/g, "")
      : "";
  const name = typeof result.nombre === "string" ? result.nombre.trim() : "";
  if (
    returnedType !== type ||
    returnedNumber !== number ||
    !name ||
    name.length > 120
  ) {
    throw new Error("La respuesta de la fuente no coincide con el documento consultado");
  }
  const optionalText = (key: string, maxLength: number) => {
    const raw = result[key];
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== "string") {
      throw new Error(`El campo ${key} de la fuente de consulta no es válido`);
    }
    const text = raw.trim();
    if (text.length > maxLength) {
      throw new Error(`El campo ${key} excede el máximo permitido`);
    }
    return text || undefined;
  };
  return {
    tipo_documento: type,
    numero_documento: number,
    nombre: name,
    nombres: optionalText("nombres", 120),
    apellido_paterno: optionalText("apellido_paterno", 120),
    apellido_materno: optionalText("apellido_materno", 120),
    nombre_comercial: optionalText("nombre_comercial", 160),
    direccion: optionalText("direccion", 250),
    estado_contribuyente: optionalText("estado_contribuyente", 80),
    condicion_domicilio: optionalText("condicion_domicilio", 80),
    departamento: optionalText("departamento", 100),
    provincia: optionalText("provincia", 100),
    distrito: optionalText("distrito", 100),
  };
}
