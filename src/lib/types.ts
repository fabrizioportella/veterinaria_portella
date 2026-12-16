export type Cliente = {
  id: number;
  nombre: string;
  dni: string | null;
  tipo_documento: "DNI" | "RUC";
  numero_documento: string | null;
  nombres: string | null;
  apellido_paterno: string | null;
  apellido_materno: string | null;
  nombre_comercial: string | null;
  estado_contribuyente: string | null;
  condicion_domicilio: string | null;
  departamento: string | null;
  provincia: string | null;
  distrito: string | null;
  telefono: string | null;
  email: string | null;
  direccion: string | null;
  notas: string | null;
  creado_en: string;
};

export type CatalogoItem = {
  id: number;
  nombre: string;
  tipo: "servicio" | "producto";
  codigo: string | null;
  descripcion: string | null;
  precio_centimos: number;
  tasa_igv_bp: number;
  stock_milesimas: number;
  unidad_medida: string;
  activo: number;
  creado_en: string;
};

export type MovimientoInventario = {
  id: number;
  catalogo_item_id: number;
  tipo: "ingreso_inicial" | "entrada" | "salida" | "venta";
  cantidad_milesimas: number;
  stock_resultante_milesimas: number;
  comprobante_id: number | null;
  usuario_id: number | null;
  motivo: string;
  creado_en: string;
  producto_nombre: string;
  unidad_medida: string;
  usuario_nombre: string | null;
};

export type EmisorTributario = {
  id: number;
  ruc: string;
  razon_social: string;
  nombre_comercial: string | null;
  direccion: string;
  regimen_tributario: string;
  ambiente: "pruebas" | "produccion";
  activo: number;
  creado_en: string;
  actualizado_en: string;
};

export type SerieTributaria = {
  id: number;
  emisor_id: number;
  tipo_comprobante: "boleta" | "factura" | "nota_credito" | "nota_debito";
  serie: string;
  siguiente_correlativo: number;
  activo: number;
  creado_en: string;
  actualizado_en: string;
  emisor_ruc?: string;
  emisor_razon_social?: string;
};

export type ComprobanteDetalle = {
  id: number;
  comprobante_id: number;
  catalogo_item_id: number | null;
  concepto: string;
  tipo_item: "servicio" | "producto" | "manual";
  cantidad_milesimas: number;
  precio_unitario_centimos: number;
  bruto_centimos: number;
  descuento_bp: number;
  descuento_centimos: number;
  igv_bp: number;
  igv_centimos: number;
  total_centimos: number;
};

export type Comprobante = {
  id: number;
  tipo_comprobante: "boleta" | "factura";
  cliente_id: number | null;
  cliente_nombre: string;
  cliente_tipo_documento: "DNI" | "RUC" | "SIN_DOCUMENTO";
  cliente_numero_documento: string | null;
  cliente_direccion: string | null;
  cliente_nombres: string | null;
  cliente_apellido_paterno: string | null;
  cliente_apellido_materno: string | null;
  cliente_nombre_comercial: string | null;
  cliente_estado_contribuyente: string | null;
  cliente_condicion_domicilio: string | null;
  cliente_departamento: string | null;
  cliente_provincia: string | null;
  cliente_distrito: string | null;
  fecha_emision: string;
  subtotal_centimos: number;
  descuento_centimos: number;
  igv_centimos: number;
  total_centimos: number;
  estado_registro: "interno";
  estado_sunat: "no_configurado" | "pendiente" | "aceptado" | "rechazado" | "error";
  serie: string | null;
  numero_correlativo: number | null;
  creado_en: string;
  detalles?: ComprobanteDetalle[];
};

export type Mascota = {
  id: number;
  cliente_id: number;
  nombre: string;
  especie: string;
  raza: string | null;
  sexo: "macho" | "hembra" | "desconocido";
  fecha_nacimiento: string | null;
  color: string | null;
  peso_kg: number | null;
  microchip: string | null;
  activo: number;
  notas: string | null;
  importante: string | null;
  creado_en: string;
  cliente_nombre?: string;
  cliente_dni?: string | null;
  cliente_tipo_documento?: "DNI" | "RUC" | null;
  cliente_numero_documento?: string | null;
};

export type Cita = {
  id: number;
  mascota_id: number;
  tipo: TipoCita;
  fecha: string;
  hora: string;
  motivo: string;
  estado: string;
  veterinario: string | null;
  notas: string | null;
  creado_en: string;
  mascota_nombre?: string;
  especie?: string;
  cliente_nombre?: string;
  cliente_telefono?: string | null;
};

export const TIPOS_CITA = ["bano", "medica", "cirugia"] as const;

export type TipoCita = (typeof TIPOS_CITA)[number];

export function isTipoCita(value: string): value is TipoCita {
  return TIPOS_CITA.some((tipo) => tipo === value);
}

export type Historial = {
  id: number;
  mascota_id: number;
  fecha: string;
  tipo: string;
  motivo_consulta: string | null;
  anamnesis: string | null;
  temperatura_c: number | null;
  fc_lpm: number | null;
  fr_rpm: number | null;
  estado_hidratacion: string | null;
  mucosas: string | null;
  tllc_seg: number | null;
  condicion_corporal: string | null;
  hallazgos: string | null;
  examenes_complementarios: string | null;
  diagnostico: string | null;
  tratamiento: string | null;
  evolucion_observaciones: string | null;
  pronostico: string | null;
  peso_kg: number | null;
  notas: string | null;
  veterinario: string | null;
  creado_en: string;
  mascota_nombre?: string;
  cliente_nombre?: string;
  cliente_tipo_documento?: "DNI" | "RUC" | null;
  cliente_numero_documento?: string | null;
};

export type Pendiente = {
  id: number;
  titulo: string;
  descripcion: string | null;
  fecha_limite: string | null;
  prioridad: "baja" | "media" | "alta";
  estado: "pendiente" | "en_progreso" | "hecho";
  mascota_id: number | null;
  cliente_id: number | null;
  creado_en: string;
  mascota_nombre?: string | null;
  cliente_nombre?: string | null;
};

export const ESPECIES = ["perro", "gato", "ave", "conejo", "reptil", "otro"] as const;

export function labelEspecie(especie: string) {
  if (!especie) return "";
  return especie.charAt(0).toUpperCase() + especie.slice(1).toLowerCase();
}

export function labelSexo(sexo: string) {
  if (!sexo) return "";
  return sexo.charAt(0).toUpperCase() + sexo.slice(1).toLowerCase();
}
export const TIPOS_HISTORIAL = [
  "consulta",
  "vacuna",
  "cirugia",
  "laboratorio",
  "desparasitacion",
  "urgencia",
  "otro",
] as const;

export const PRONOSTICOS = [
  { value: "favorable", label: "Favorable" },
  { value: "reservado", label: "Reservado" },
  { value: "desfavorable", label: "Desfavorable" },
  { value: "en_observacion", label: "En observación" },
] as const;

export function labelPronostico(value: string) {
  const found = PRONOSTICOS.find((p) => p.value === value);
  return found?.label || value;
}

export function parsePronosticos(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
export const ESTADOS_CITA = [
  "programada",
  "confirmada",
  "en_curso",
  "completada",
  "cancelada",
  "no_asistio",
] as const;
