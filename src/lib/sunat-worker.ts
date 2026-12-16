import { getDb } from "./db";
import {
  saveSunatArtifact,
  saveSunatResumenArtifact,
} from "./sunat-artifacts";
import {
  generateSignedInvoiceXml,
  generateSignedDailySummary,
  reserveComprobanteFiscalNumber,
} from "./sunat-xml";
import {
  createSunatZip,
  getStatus,
  parseCdrZip,
  recordSunatAudit,
  sendBill,
  sendSummary,
} from "./sunat-soap";
import {
  getActiveEmisor,
  isSunatEnabled,
} from "./sunat-config";

type JobRow = {
  id: number;
  comprobante_id: number | null;
  resumen_id: number | null;
  tipo: "generar" | "send_bill" | "send_summary" | "consultar_ticket" | "consultar_cdr";
  estado: string;
  intento: number;
  max_intentos: number;
  siguiente_intento_en: string;
  payload_hash: string | null;
  ultimo_error: string | null;
};

function backoffMinutes(attempt: number) {
  return Math.min(60 * 24, 2 ** Math.min(attempt, 10));
}

export function enqueueComprobante(comprobanteId: number) {
  if (!isSunatEnabled()) {
    throw new Error("La emisión SUNAT está desactivada");
  }
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id FROM sunat_trabajos
       WHERE comprobante_id = ? AND tipo = 'send_bill' AND estado IN ('pendiente','en_proceso')`
    )
    .get(comprobanteId);
  if (existing) return Number((existing as { id: number }).id);
  const result = db
    .prepare(
      `INSERT INTO sunat_trabajos (comprobante_id, tipo)
       VALUES (?, 'send_bill')`
    )
    .run(comprobanteId);
  db.prepare(
    `UPDATE comprobantes SET estado_sunat = 'pendiente' WHERE id = ?`
  ).run(comprobanteId);
  db.prepare(
    `INSERT INTO comprobante_eventos (comprobante_id, tipo, mensaje)
     VALUES (?, 'cola_sunat', 'Comprobante agregado a la cola de envío SUNAT')`
  ).run(comprobanteId);
  return Number(result.lastInsertRowid);
}

export function ensureDailySummary(date: string) {
  const emisor = getActiveEmisor();
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT id, correlativo FROM sunat_resumenes
       WHERE emisor_id = ? AND tipo = 'resumen_diario' AND fecha_documento = ?
       ORDER BY correlativo DESC LIMIT 1`
    )
    .get(emisor.id, date) as { id: number; correlativo: number } | undefined;
  if (existing) return existing.id;
  const count = db
    .prepare(
      `SELECT COUNT(*) AS count FROM sunat_resumenes
       WHERE emisor_id = ? AND tipo = 'resumen_diario' AND fecha_documento = ?`
    )
    .get(emisor.id, date) as { count: number };
  const result = db
    .prepare(
      `INSERT INTO sunat_resumenes
       (emisor_id, tipo, fecha_documento, correlativo)
       VALUES (?, 'resumen_diario', ?, ?)`
    )
    .run(emisor.id, date, count.count + 1);
  const resumenId = Number(result.lastInsertRowid);
  db.prepare(
    `INSERT INTO sunat_trabajos (resumen_id, tipo)
     VALUES (?, 'send_summary')`
  ).run(resumenId);
  return resumenId;
}

function claimJob(job: JobRow) {
  const db = getDb();
  const result = db.prepare(
    `UPDATE sunat_trabajos
     SET estado = 'en_proceso', reclamado_en = datetime('now','localtime'),
         intento = intento + 1, actualizado_en = datetime('now','localtime')
     WHERE id = ? AND estado = 'pendiente'
       AND siguiente_intento_en <= datetime('now','localtime')`
  ).run(job.id);
  return result.changes === 1;
}

function failJob(job: JobRow, error: unknown) {
  const db = getDb();
  const message = error instanceof Error ? error.message : "Error no identificado";
  const nextAttempt = job.intento + 1;
  if (nextAttempt >= job.max_intentos) {
    db.prepare(
      `UPDATE sunat_trabajos
       SET estado = 'fallido', ultimo_error = ?, actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    ).run(message.slice(0, 500), job.id);
  } else {
    db.prepare(
      `UPDATE sunat_trabajos
       SET estado = 'pendiente', ultimo_error = ?, reclamado_en = NULL,
           siguiente_intento_en = datetime('now','localtime', '+' || ? || ' minutes'),
           actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    ).run(message.slice(0, 500), backoffMinutes(nextAttempt), job.id);
  }
  if (job.comprobante_id) {
    db.prepare(
      `UPDATE comprobantes SET estado_sunat = 'error' WHERE id = ?`
    ).run(job.comprobante_id);
  }
}

async function processSendBill(job: JobRow) {
  if (!job.comprobante_id) throw new Error("Trabajo send_bill sin comprobante");
  const generated = generateSignedInvoiceXml(job.comprobante_id);
  const original = saveSunatArtifact({
    comprobanteId: job.comprobante_id,
    tipo: "xml_original",
    contenido: generated.xmlOriginal,
    tipoMime: "application/xml",
  });
  const signed = saveSunatArtifact({
    comprobanteId: job.comprobante_id,
    tipo: "xml_firmado",
    contenido: generated.xmlSigned,
    tipoMime: "application/xml",
  });
  const db = getDb();
  db.prepare(
    `UPDATE comprobantes
     SET xml_original_path = ?, xml_firmado_path = ?, serie = ?, numero_correlativo = ?
     WHERE id = ?`
  ).run(original.sha256, signed.sha256, generated.serie, generated.numero, job.comprobante_id);

  const zipName = `${generated.documentName}.ZIP`;
  const xmlName = `${generated.documentName}.XML`;
  const zip = createSunatZip(xmlName, generated.xmlSigned);
  recordSunatAudit({
    comprobanteId: job.comprobante_id,
    trabajoId: job.id,
    direccion: "salida",
    operacion: "sendBill",
    solicitud: zip,
  });
  const cdrZip = await sendBill(zipName, zip);
  recordSunatAudit({
    comprobanteId: job.comprobante_id,
    trabajoId: job.id,
    direccion: "entrada",
    operacion: "sendBill",
    respuesta: cdrZip,
  });
  const cdr = parseCdrZip(cdrZip);
  const cdrArtifact = saveSunatArtifact({
    comprobanteId: job.comprobante_id,
    tipo: "cdr",
    contenido: cdrZip,
    tipoMime: "application/zip",
  });
  db.prepare(
    `UPDATE comprobantes
     SET estado_sunat = ?, constancia_path = ?, respuesta_sunat_json = ?
     WHERE id = ?`
  ).run(
    cdr.status === "rechazado" ? "rechazado" : "aceptado",
    cdrArtifact.sha256,
    JSON.stringify({
      code: cdr.code,
      description: cdr.description,
      notes: cdr.notes,
      referenceId: cdr.referenceId,
      documentId: cdr.documentId,
    }),
    job.comprobante_id
  );
  recordSunatAudit({
    comprobanteId: job.comprobante_id,
    trabajoId: job.id,
    direccion: "entrada",
    operacion: "CDR",
    estadoSunat: cdr.status,
    codigoSunat: cdr.code,
    mensaje: cdr.description,
    detalle: { notes: cdr.notes },
  });
  db.prepare(
    `UPDATE sunat_trabajos
     SET estado = 'completado', actualizado_en = datetime('now','localtime')
     WHERE id = ?`
  ).run(job.id);
}

async function processSendSummary(job: JobRow) {
  if (!job.resumen_id) throw new Error("Trabajo send_summary sin resumen");
  const db = getDb();
  const summary = db
    .prepare(`SELECT * FROM sunat_resumenes WHERE id = ?`)
    .get(job.resumen_id) as Record<string, unknown> | undefined;
  if (!summary) throw new Error("Resumen no encontrado");
  const generated = generateSignedDailySummary(
    Number(summary.emisor_id),
    String(summary.fecha_documento),
    Number(summary.correlativo)
  );
  const originalArtifact = saveSunatResumenArtifact({
    resumenId: job.resumen_id,
    tipo: "xml_original",
    contenido: generated.xmlOriginal,
    tipoMime: "application/xml",
  });
  const signedArtifact = saveSunatResumenArtifact({
    resumenId: job.resumen_id,
    tipo: "xml_firmado",
    contenido: generated.xmlSigned,
    tipoMime: "application/xml",
  });
  const zipName = `${generated.documentName}.ZIP`;
  const xmlName = `${generated.documentName}.XML`;
  const zip = createSunatZip(xmlName, generated.xmlSigned);
  const zipArtifact = saveSunatResumenArtifact({
    resumenId: job.resumen_id,
    tipo: "zip",
    contenido: zip,
    tipoMime: "application/zip",
  });
  const ticket = await sendSummary(zipName, zip);
  db.prepare(
    `UPDATE sunat_resumenes
     SET estado = 'enviado', ticket = ?, xml_original_path = ?,
         xml_firmado_path = ?, zip_path = ?, actualizado_en = datetime('now','localtime')
     WHERE id = ?`
  ).run(
    ticket,
    String(originalArtifact.sha256),
    String(signedArtifact.sha256),
    String(zipArtifact.sha256),
    job.resumen_id
  );
  db.prepare(
    `INSERT INTO sunat_trabajos (resumen_id, tipo)
     VALUES (?, 'consultar_ticket')`
  ).run(job.resumen_id);
  db.prepare(
    `UPDATE sunat_trabajos SET estado = 'completado' WHERE id = ?`
  ).run(job.id);
  recordSunatAudit({
    resumenId: job.resumen_id,
    trabajoId: job.id,
    direccion: "entrada",
    operacion: "sendSummary",
    estadoSunat: "enviado",
    codigoSunat: ticket,
  });
}

async function processConsultarTicket(job: JobRow) {
  if (!job.resumen_id) throw new Error("Trabajo consultar_ticket sin resumen");
  const db = getDb();
  const summary = db
    .prepare(`SELECT ticket FROM sunat_resumenes WHERE id = ?`)
    .get(job.resumen_id) as { ticket: string } | undefined;
  if (!summary?.ticket) throw new Error("Resumen sin ticket");
  const status = await getStatus(summary.ticket);
  if (status.statusCode === "98") {
    db.prepare(
      `UPDATE sunat_resumenes SET estado = 'en_proceso', actualizado_en = datetime('now','localtime') WHERE id = ?`
    ).run(job.resumen_id);
    db.prepare(
      `UPDATE sunat_trabajos
       SET estado = 'pendiente', siguiente_intento_en = datetime('now','localtime', '+2 minutes'),
           actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    ).run(job.id);
    return;
  }
  if (!status.content) throw new Error(`Ticket SUNAT sin CDR; estado ${status.statusCode || "desconocido"}`);
  const cdr = parseCdrZip(status.content);
  const cdrArtifact = saveSunatResumenArtifact({
    resumenId: job.resumen_id,
    tipo: "cdr",
    contenido: status.content,
    tipoMime: "application/zip",
  });
  db.prepare(
    `UPDATE sunat_resumenes
     SET estado = ?, cdr_path = ?, actualizado_en = datetime('now','localtime')
     WHERE id = ?`
  ).run(
    cdr.status === "rechazado" ? "rechazado" : "aceptado",
    cdrArtifact.sha256,
    job.resumen_id
  );
  db.prepare(
    `UPDATE sunat_trabajos SET estado = 'completado', actualizado_en = datetime('now','localtime') WHERE id = ?`
  ).run(job.id);
  recordSunatAudit({
    resumenId: job.resumen_id,
    trabajoId: job.id,
    direccion: "entrada",
    operacion: "getStatus",
    estadoSunat: cdr.status,
    codigoSunat: cdr.code,
    mensaje: cdr.description,
  });
}

export async function runSunatWorker(limit = 20) {
  if (!isSunatEnabled()) return { processed: 0, reason: "disabled" };
  const db = getDb();
  const jobs = db
    .prepare(
      `SELECT * FROM sunat_trabajos
       WHERE estado = 'pendiente' AND siguiente_intento_en <= datetime('now','localtime')
       ORDER BY id LIMIT ?`
    )
    .all(limit) as JobRow[];
  let processed = 0;
  for (const job of jobs) {
    if (!claimJob(job)) continue;
    try {
      if (job.tipo === "send_bill") await processSendBill(job);
      else if (job.tipo === "send_summary") await processSendSummary(job);
      else if (job.tipo === "consultar_ticket") await processConsultarTicket(job);
      else throw new Error(`Tipo de trabajo no implementado: ${job.tipo}`);
      processed++;
    } catch (error) {
      failJob(job, error);
    }
  }
  return { processed };
}
