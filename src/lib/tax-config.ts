import { getDb } from "./db";
import type { EmisorTributario, SerieTributaria } from "./types";
import { validatePeruDocument } from "./billing";

export type EmisorInput = {
  ruc: string;
  razon_social: string;
  nombre_comercial?: string;
  direccion: string;
  regimen_tributario: string;
  ambiente: "pruebas" | "produccion";
  activo: 0 | 1;
};

export type SerieInput = {
  emisor_id: number;
  tipo_comprobante: SerieTributaria["tipo_comprobante"];
  serie: string;
  siguiente_correlativo: number;
  activo: 0 | 1;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown, field: string, maxLength: number) {
  if (typeof value !== "string") throw new Error(`${field} es obligatorio`);
  const result = value.trim();
  if (!result) throw new Error(`${field} es obligatorio`);
  if (result.length > maxLength) {
    throw new Error(`${field} supera el máximo de ${maxLength} caracteres`);
  }
  return result;
}

export function parseEmisorInput(value: unknown): EmisorInput {
  if (!isRecord(value)) throw new Error("Datos del emisor inválidos");
  const ruc = typeof value.ruc === "string" ? value.ruc.replace(/\D/g, "") : "";
  const rucError = validatePeruDocument("RUC", ruc);
  if (rucError) throw new Error(rucError);
  const ambiente = value.ambiente;
  if (ambiente !== "pruebas" && ambiente !== "produccion") {
    throw new Error("Selecciona un ambiente válido");
  }
  const activo = value.activo === undefined ? 1 : Number(value.activo);
  if (activo !== 0 && activo !== 1) throw new Error("Estado del emisor inválido");
  return {
    ruc,
    razon_social: text(value.razon_social, "La razón social", 160),
    nombre_comercial:
      typeof value.nombre_comercial === "string" && value.nombre_comercial.trim()
        ? text(value.nombre_comercial, "El nombre comercial", 160)
        : undefined,
    direccion: text(value.direccion, "La dirección fiscal", 250),
    regimen_tributario: text(value.regimen_tributario, "El régimen tributario", 100),
    ambiente,
    activo,
  };
}

export function parseSerieInput(value: unknown): SerieInput {
  if (!isRecord(value)) throw new Error("Datos de serie inválidos");
  const emisorId = Number(value.emisor_id);
  if (!Number.isInteger(emisorId) || emisorId <= 0) {
    throw new Error("Selecciona un emisor válido");
  }
  const type = value.tipo_comprobante;
  if (
    type !== "boleta" &&
    type !== "factura" &&
    type !== "nota_credito" &&
    type !== "nota_debito"
  ) {
    throw new Error("Tipo de comprobante inválido");
  }
  const serie = text(value.serie, "La serie", 10).toUpperCase();
  const nextNumber = Number(value.siguiente_correlativo);
  if (!Number.isSafeInteger(nextNumber) || nextNumber <= 0) {
    throw new Error("El siguiente correlativo debe ser un entero positivo");
  }
  const active = value.activo === undefined ? 1 : Number(value.activo);
  if (active !== 0 && active !== 1) throw new Error("Estado de serie inválido");
  return {
    emisor_id: emisorId,
    tipo_comprobante: type,
    serie,
    siguiente_correlativo: nextNumber,
    activo: active,
  };
}

export function listEmisores(): EmisorTributario[] {
  return getDb()
    .prepare(
      `SELECT * FROM emisores_tributarios
       ORDER BY activo DESC, creado_en DESC, id DESC`
    )
    .all() as EmisorTributario[];
}

export function createEmisor(input: EmisorInput) {
  const result = getDb()
    .prepare(
      `INSERT INTO emisores_tributarios
       (ruc, razon_social, nombre_comercial, direccion, regimen_tributario, ambiente, activo)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      input.ruc,
      input.razon_social,
      input.nombre_comercial || null,
      input.direccion,
      input.regimen_tributario,
      input.ambiente,
      input.activo
    );
  return Number(result.lastInsertRowid);
}

export function updateEmisor(id: number, input: EmisorInput) {
  return getDb()
    .prepare(
      `UPDATE emisores_tributarios
       SET razon_social = ?, nombre_comercial = ?, direccion = ?,
           regimen_tributario = ?, ambiente = ?, activo = ?,
           actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    )
    .run(
      input.razon_social,
      input.nombre_comercial || null,
      input.direccion,
      input.regimen_tributario,
      input.ambiente,
      input.activo,
      id
    );
}

export function listSeries(): SerieTributaria[] {
  return getDb()
    .prepare(
      `SELECT s.*, e.ruc AS emisor_ruc, e.razon_social AS emisor_razon_social
       FROM series_tributarias s
       JOIN emisores_tributarios e ON e.id = s.emisor_id
       ORDER BY s.activo DESC, e.ruc, s.tipo_comprobante, s.serie`
    )
    .all() as SerieTributaria[];
}

export function createSerie(input: SerieInput) {
  const db = getDb();
  const emitter = db
    .prepare(`SELECT id FROM emisores_tributarios WHERE id = ?`)
    .get(input.emisor_id);
  if (!emitter) throw new Error("El emisor seleccionado no existe");
  const result = db
    .prepare(
      `INSERT INTO series_tributarias
       (emisor_id, tipo_comprobante, serie, siguiente_correlativo, activo)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(
      input.emisor_id,
      input.tipo_comprobante,
      input.serie,
      input.siguiente_correlativo,
      input.activo
    );
  return Number(result.lastInsertRowid);
}

export function updateSerie(id: number, input: SerieInput) {
  const db = getDb();
  const emitter = db
    .prepare(`SELECT id FROM emisores_tributarios WHERE id = ?`)
    .get(input.emisor_id);
  if (!emitter) throw new Error("El emisor seleccionado no existe");
  return db.prepare(
    `UPDATE series_tributarias
     SET emisor_id = ?, tipo_comprobante = ?, serie = ?, siguiente_correlativo = ?,
         activo = ?, actualizado_en = datetime('now','localtime')
     WHERE id = ?`
  ).run(
    input.emisor_id,
    input.tipo_comprobante,
    input.serie,
    input.siguiente_correlativo,
    input.activo,
    id
  );
}

export function deactivateSerie(id: number) {
  return getDb()
    .prepare(
      `UPDATE series_tributarias
       SET activo = 0, actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    )
    .run(id);
}
