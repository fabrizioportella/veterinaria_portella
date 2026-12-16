import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  unlinkSync,
} from "node:fs";
import path from "node:path";
import { getDb } from "./db";

export type SunatArtifactType = "xml_original" | "xml_firmado" | "cdr" | "pdf";

export type SunatArtifact = {
  id: number;
  comprobante_id: number;
  tipo: SunatArtifactType;
  sha256: string;
  tipo_mime: string;
  bytes: number;
  creado_en: string;
};

function getArtifactDirectory() {
  return path.resolve(process.cwd(), "data", "sunat-artifacts");
}

function assertArtifactType(value: string): asserts value is SunatArtifactType {
  if (
    value !== "xml_original" &&
    value !== "xml_firmado" &&
    value !== "cdr" &&
    value !== "pdf"
  ) {
    throw new Error("Tipo de archivo SUNAT inválido");
  }
}

function getPrivateDirectory(comprobanteId: number) {
  if (!Number.isSafeInteger(comprobanteId) || comprobanteId <= 0) {
    throw new Error("Comprobante inválido");
  }
  const directory = path.join(
    getArtifactDirectory(),
    `comprobante-${comprobanteId}`
  );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(getArtifactDirectory(), 0o700);
  chmodSync(directory, 0o700);
  return directory;
}

function resolveStoredPath(relativePath: string) {
  const filePath = path.resolve(process.cwd(), "data", relativePath);
  const dataDirectory = path.resolve(process.cwd(), "data");
  const artifactDirectory = getArtifactDirectory();
  const relative = path.relative(dataDirectory, filePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Ruta de archivo SUNAT inválida");
  }
  const relativeToArtifactDirectory = path.relative(artifactDirectory, filePath);
  if (
    !relativeToArtifactDirectory ||
    relativeToArtifactDirectory.startsWith("..") ||
    path.isAbsolute(relativeToArtifactDirectory)
  ) {
    throw new Error("Ruta de archivo SUNAT inválida");
  }
  const resolvedRoot = realpathSync(artifactDirectory);
  const resolvedFile = realpathSync(filePath);
  const withinRoot = path.relative(resolvedRoot, resolvedFile);
  if (!withinRoot || withinRoot.startsWith("..") || path.isAbsolute(withinRoot)) {
    throw new Error("El archivo SUNAT está fuera del almacenamiento privado");
  }
  return resolvedFile;
}

export function saveSunatArtifact(input: {
  comprobanteId: number;
  tipo: SunatArtifactType;
  contenido: Uint8Array | string;
  tipoMime: string;
}): SunatArtifact {
  assertArtifactType(input.tipo);
  if (!input.tipoMime.trim() || input.tipoMime.length > 120) {
    throw new Error("Tipo MIME inválido");
  }
  const content = Buffer.from(input.contenido);
  if (content.length === 0) throw new Error("El archivo SUNAT no puede estar vacío");

  const directory = getPrivateDirectory(input.comprobanteId);
  const filename = `${input.tipo}-${randomUUID()}.bin`;
  const filePath = path.join(directory, filename);
  const relativePath = path.relative(path.resolve(process.cwd(), "data"), filePath);
  const digest = createHash("sha256").update(content).digest("hex");
  writeFileSync(filePath, content, { flag: "wx", mode: 0o600 });

  try {
    const result = getDb()
      .prepare(
        `INSERT INTO sunat_archivos
         (comprobante_id, tipo, ruta_relativa, sha256, tipo_mime, bytes)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.comprobanteId,
        input.tipo,
        relativePath,
        digest,
        input.tipoMime.trim(),
        content.length
      );
    return {
      id: Number(result.lastInsertRowid),
      comprobante_id: input.comprobanteId,
      tipo: input.tipo,
      sha256: digest,
      tipo_mime: input.tipoMime.trim(),
      bytes: content.length,
      creado_en: new Date().toISOString(),
    };
  } catch (error) {
    try {
      unlinkSync(filePath);
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "No se pudo registrar el archivo SUNAT ni limpiar el archivo temporal"
      );
    }
    throw error;
  }
}

export function listSunatArtifacts(comprobanteId: number): SunatArtifact[] {
  if (!Number.isSafeInteger(comprobanteId) || comprobanteId <= 0) {
    throw new Error("Comprobante inválido");
  }
  return getDb()
    .prepare(
      `SELECT id, comprobante_id, tipo, sha256, tipo_mime, bytes, creado_en
       FROM sunat_archivos WHERE comprobante_id = ? ORDER BY id`
    )
    .all(comprobanteId)
    .map((row) => {
      const artifact = row as Record<string, unknown>;
      const type = String(artifact.tipo);
      assertArtifactType(type);
      return {
        id: Number(artifact.id),
        comprobante_id: Number(artifact.comprobante_id),
        tipo: type,
        sha256: String(artifact.sha256),
        tipo_mime: String(artifact.tipo_mime),
        bytes: Number(artifact.bytes),
        creado_en: String(artifact.creado_en),
      };
    });
}

export function readSunatArtifact(id: number): {
  artifact: SunatArtifact;
  contenido: Buffer;
} {
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new Error("Archivo SUNAT inválido");
  }
  const row = getDb()
    .prepare(
      `SELECT id, comprobante_id, tipo, ruta_relativa, sha256, tipo_mime, bytes, creado_en
       FROM sunat_archivos WHERE id = ?`
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) throw new Error("Archivo SUNAT no encontrado");
  const type = String(row.tipo);
  assertArtifactType(type);
  const artifact: SunatArtifact = {
    id: Number(row.id),
    comprobante_id: Number(row.comprobante_id),
    tipo: type,
    sha256: String(row.sha256),
    tipo_mime: String(row.tipo_mime),
    bytes: Number(row.bytes),
    creado_en: String(row.creado_en),
  };
  const content = readFileSync(resolveStoredPath(String(row.ruta_relativa)));
  const digest = createHash("sha256").update(content).digest("hex");
  if (content.length !== artifact.bytes || digest !== artifact.sha256) {
    throw new Error("El archivo SUNAT no coincide con su registro de integridad");
  }
  return { artifact, contenido: content };
}

export function saveSunatResumenArtifact(input: {
  resumenId: number;
  tipo: "xml_original" | "xml_firmado" | "zip" | "cdr";
  contenido: Uint8Array | string;
  tipoMime: string;
}) {
  if (!["xml_original", "xml_firmado", "zip", "cdr"].includes(input.tipo)) {
    throw new Error("Tipo de archivo de resumen inválido");
  }
  if (!Number.isSafeInteger(input.resumenId) || input.resumenId <= 0) {
    throw new Error("Resumen inválido");
  }
  if (!input.tipoMime.trim()) throw new Error("Tipo MIME inválido");
  const content = Buffer.from(input.contenido);
  if (content.length === 0) throw new Error("El archivo de resumen no puede estar vacío");
  const directory = path.join(
    getArtifactDirectory(),
    `resumen-${input.resumenId}`
  );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const filePath = path.join(directory, `${input.tipo}-${randomUUID()}.bin`);
  const relativePath = path.relative(path.resolve(process.cwd(), "data"), filePath);
  const digest = createHash("sha256").update(content).digest("hex");
  writeFileSync(filePath, content, { flag: "wx", mode: 0o600 });
  try {
    const result = getDb()
      .prepare(
        `INSERT INTO sunat_resumen_archivos
         (resumen_id, tipo, ruta_relativa, sha256, tipo_mime, bytes)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.resumenId,
        input.tipo,
        relativePath,
        digest,
        input.tipoMime.trim(),
        content.length
      );
    return {
      id: Number(result.lastInsertRowid),
      resumen_id: input.resumenId,
      tipo: input.tipo,
      sha256: digest,
      tipo_mime: input.tipoMime.trim(),
      bytes: content.length,
    };
  } catch (error) {
    try {
      unlinkSync(filePath);
    } catch {
      // Preserve the original database error.
    }
    throw error;
  }
}
