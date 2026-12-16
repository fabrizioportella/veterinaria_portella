import { getDb } from "./db";
import type {
  CatalogoItem,
  Cita,
  Cliente,
  Comprobante,
  ComprobanteDetalle,
  Historial,
  MovimientoInventario,
  Mascota,
  Pendiente,
} from "./types";
import {
  calculateBillingLine,
  calculateBillingTotals,
  type BillingLineInput,
} from "./billing";

export function listClientes(q?: string): Cliente[] {
  const db = getDb();
  if (q?.trim()) {
    const like = `%${q.trim()}%`;
    return db
      .prepare(
        `SELECT * FROM clientes
         WHERE nombre LIKE ? OR dni LIKE ? OR numero_documento LIKE ?
           OR telefono LIKE ? OR email LIKE ?
         ORDER BY nombre COLLATE NOCASE`
      )
      .all(like, like, like, like, like) as Cliente[];
  }
  return db
    .prepare(`SELECT * FROM clientes ORDER BY nombre COLLATE NOCASE`)
    .all() as Cliente[];
}

export function getCliente(id: number): Cliente | undefined {
  return getDb().prepare(`SELECT * FROM clientes WHERE id = ?`).get(id) as
    | Cliente
    | undefined;
}

export function createCliente(data: {
  nombre: string;
  dni?: string;
  tipo_documento?: "DNI" | "RUC";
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
}) {
  const documentType = data.tipo_documento || "DNI";
  const documentNumber = data.numero_documento?.trim() || data.dni?.trim() || null;
  const result = getDb()
    .prepare(
      `INSERT INTO clientes
       (nombre, dni, tipo_documento, numero_documento, nombres, apellido_paterno,
        apellido_materno, nombre_comercial, estado_contribuyente, condicion_domicilio,
        departamento, provincia, distrito, telefono, email, direccion, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.nombre.trim(),
      documentType === "DNI" ? documentNumber : null,
      documentType,
      documentNumber,
      data.nombres?.trim() || null,
      data.apellido_paterno?.trim() || null,
      data.apellido_materno?.trim() || null,
      data.nombre_comercial?.trim() || null,
      data.estado_contribuyente?.trim() || null,
      data.condicion_domicilio?.trim() || null,
      data.departamento?.trim() || null,
      data.provincia?.trim() || null,
      data.distrito?.trim() || null,
      data.telefono?.trim() || null,
      data.email?.trim() || null,
      data.direccion?.trim() || null,
      data.notas?.trim() || null
    );
  return Number(result.lastInsertRowid);
}

export function updateCliente(
  id: number,
  data: {
    nombre: string;
    dni?: string;
    tipo_documento?: "DNI" | "RUC";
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
  }
) {
  const documentType = data.tipo_documento || "DNI";
  const documentNumber = data.numero_documento?.trim() || data.dni?.trim() || null;
  getDb()
    .prepare(
      `UPDATE clientes
       SET nombre = ?, dni = ?, tipo_documento = ?, numero_documento = ?,
           nombres = ?, apellido_paterno = ?, apellido_materno = ?, nombre_comercial = ?,
           estado_contribuyente = ?, condicion_domicilio = ?, departamento = ?,
           provincia = ?, distrito = ?, telefono = ?, email = ?,
           direccion = ?, notas = ?
       WHERE id = ?`
    )
    .run(
      data.nombre.trim(),
      documentType === "DNI" ? documentNumber : null,
      documentType,
      documentNumber,
      data.nombres?.trim() || null,
      data.apellido_paterno?.trim() || null,
      data.apellido_materno?.trim() || null,
      data.nombre_comercial?.trim() || null,
      data.estado_contribuyente?.trim() || null,
      data.condicion_domicilio?.trim() || null,
      data.departamento?.trim() || null,
      data.provincia?.trim() || null,
      data.distrito?.trim() || null,
      data.telefono?.trim() || null,
      data.email?.trim() || null,
      data.direccion?.trim() || null,
      data.notas?.trim() || null,
      id
    );
}

export function deleteCliente(id: number) {
  getDb().prepare(`DELETE FROM clientes WHERE id = ?`).run(id);
}

export function listCatalogoItems(includeInactive = false): CatalogoItem[] {
  const where = includeInactive ? "" : "WHERE activo = 1";
  return getDb()
    .prepare(`SELECT * FROM catalogo_items ${where} ORDER BY tipo, nombre COLLATE NOCASE`)
    .all() as CatalogoItem[];
}

function assertCatalogCodeAvailable(
  database: ReturnType<typeof getDb>,
  code: string | null,
  exceptId?: number
) {
  if (!code) return;
  const duplicate = exceptId === undefined
    ? database
        .prepare(`SELECT id FROM catalogo_items WHERE codigo = ? COLLATE NOCASE`)
        .get(code)
    : database
        .prepare(`SELECT id FROM catalogo_items WHERE codigo = ? COLLATE NOCASE AND id != ?`)
        .get(code, exceptId);
  if (duplicate) throw new Error("Ese código ya está registrado");
}

export function saveCatalogoItem(data: {
  id?: number;
  nombre: string;
  tipo: "servicio" | "producto";
  codigo?: string | null;
  descripcion?: string;
  precio_centimos: number;
  tasa_igv_bp?: number;
  unidad_medida?: string;
  stock_milesimas?: number;
  creado_por?: number;
}) {
  const db = getDb();
  if (data.id) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const existing = db
        .prepare(
          `SELECT tipo, stock_milesimas, codigo, unidad_medida, tasa_igv_bp
           FROM catalogo_items WHERE id = ?`
        )
        .get(data.id) as
        | {
            tipo: CatalogoItem["tipo"];
            stock_milesimas: number;
            codigo: string | null;
            unidad_medida: string;
            tasa_igv_bp: number;
          }
        | undefined;
      if (!existing) throw new Error("El concepto ya no existe");
      const code =
        data.codigo === undefined
          ? existing.codigo
          : data.codigo?.trim().toUpperCase() || null;
      const unit =
        data.unidad_medida === undefined
          ? existing.unidad_medida
          : data.unidad_medida.trim();
      const taxRate = data.tasa_igv_bp ?? existing.tasa_igv_bp;
      if (!unit || unit.length > 30) throw new Error("La unidad de medida no es válida");
      assertCatalogCodeAvailable(db, code, data.id);
      if (existing.tipo !== data.tipo) {
        const movement = db
          .prepare(
            `SELECT id FROM movimientos_inventario WHERE catalogo_item_id = ? LIMIT 1`
          )
          .get(data.id);
        if (existing.stock_milesimas > 0 || movement) {
          throw new Error("No se puede cambiar el tipo de un producto con historial de inventario");
        }
      }
      db.prepare(
        `UPDATE catalogo_items
         SET nombre = ?, tipo = ?, codigo = ?, descripcion = ?, precio_centimos = ?,
             tasa_igv_bp = ?, unidad_medida = ?
         WHERE id = ?`
      ).run(
        data.nombre.trim(),
        data.tipo,
        code,
        data.descripcion?.trim() || null,
        data.precio_centimos,
        taxRate,
        unit,
        data.id
      );
      db.exec("COMMIT");
      return data.id;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
  const initialStock = data.tipo === "producto" ? data.stock_milesimas ?? 0 : 0;
  const taxRate = data.tasa_igv_bp ?? 1800;
  const code = data.codigo?.trim().toUpperCase() || null;
  const unit = data.unidad_medida?.trim() || "unidad";
  if (!Number.isSafeInteger(initialStock) || initialStock < 0) {
    throw new Error("La cantidad inicial de stock no es válida");
  }
  if (!unit || unit.length > 30) throw new Error("La unidad de medida no es válida");
  db.exec("BEGIN IMMEDIATE");
  try {
    assertCatalogCodeAvailable(db, code);
    const result = db
      .prepare(
        `INSERT INTO catalogo_items
         (nombre, tipo, codigo, descripcion, precio_centimos, tasa_igv_bp,
          stock_milesimas, unidad_medida)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.nombre.trim(),
        data.tipo,
        code,
        data.descripcion?.trim() || null,
        data.precio_centimos,
        taxRate,
        initialStock,
        unit
      );
    const id = Number(result.lastInsertRowid);
    if (initialStock > 0) {
      db.prepare(
        `INSERT INTO movimientos_inventario
         (catalogo_item_id, tipo, cantidad_milesimas, stock_resultante_milesimas,
          usuario_id, motivo)
         VALUES (?, 'ingreso_inicial', ?, ?, ?, 'Stock inicial')`
      ).run(id, initialStock, initialStock, data.creado_por ?? null);
    }
    db.exec("COMMIT");
    return id;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function archiveCatalogoItem(id: number) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const item = db
      .prepare(`SELECT tipo, stock_milesimas FROM catalogo_items WHERE id = ?`)
      .get(id) as { tipo: CatalogoItem["tipo"]; stock_milesimas: number } | undefined;
    if (!item) throw new Error("El concepto ya no existe");
    if (item.tipo === "producto" && item.stock_milesimas > 0) {
      throw new Error("Retira el stock del producto antes de desactivarlo");
    }
    db.prepare(`UPDATE catalogo_items SET activo = 0 WHERE id = ?`).run(id);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function listInventoryMovements(limit = 100): MovimientoInventario[] {
  return getDb()
    .prepare(
      `SELECT movimientos_inventario.*, catalogo_items.nombre AS producto_nombre,
              catalogo_items.unidad_medida AS unidad_medida,
              usuarios.nombre AS usuario_nombre
       FROM movimientos_inventario
       JOIN catalogo_items ON catalogo_items.id = movimientos_inventario.catalogo_item_id
       LEFT JOIN usuarios ON usuarios.id = movimientos_inventario.usuario_id
       ORDER BY movimientos_inventario.id DESC
       LIMIT ?`
    )
    .all(limit) as MovimientoInventario[];
}

export function recordInventoryMovement(data: {
  catalogo_item_id: number;
  tipo: "entrada" | "salida";
  cantidad_milesimas: number;
  motivo: string;
  usuario_id: number;
}) {
  if (!Number.isSafeInteger(data.cantidad_milesimas) || data.cantidad_milesimas <= 0) {
    throw new Error("La cantidad debe ser un entero positivo en milésimas");
  }
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const item = db
      .prepare(
        `SELECT nombre, stock_milesimas FROM catalogo_items
         WHERE id = ? AND tipo = 'producto' AND activo = 1`
      )
      .get(data.catalogo_item_id) as
      | { nombre: string; stock_milesimas: number }
      | undefined;
    if (!item) throw new Error("El producto no existe o está inactivo");

    const delta = data.tipo === "entrada" ? data.cantidad_milesimas : -data.cantidad_milesimas;
    const stockAfter = item.stock_milesimas + delta;
    if (stockAfter < 0) throw new Error(`Stock insuficiente para ${item.nombre}`);
    if (!Number.isSafeInteger(stockAfter) || stockAfter > 1_000_000_000_000) {
      throw new Error("La existencia excede el límite permitido");
    }
    const updated = db
      .prepare(
        `UPDATE catalogo_items
         SET stock_milesimas = stock_milesimas + ?
         WHERE id = ? AND stock_milesimas + ? BETWEEN 0 AND 1000000000000`
      )
      .run(delta, data.catalogo_item_id, delta);
    if (Number(updated.changes) !== 1) {
      throw new Error(`Stock insuficiente para ${item.nombre}`);
    }
    db.prepare(
      `INSERT INTO movimientos_inventario
       (catalogo_item_id, tipo, cantidad_milesimas, stock_resultante_milesimas,
        usuario_id, motivo)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      data.catalogo_item_id,
      data.tipo,
      delta,
      stockAfter,
      data.usuario_id,
      data.motivo.trim()
    );
    db.exec("COMMIT");
    return { stock_milesimas: stockAfter };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function createComprobante(data: {
  clave_idempotencia: string;
  tipo_comprobante: "boleta" | "factura";
  cliente_id?: number | null;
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
  creado_por: number;
  detalles: BillingLineInput[];
}) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db
      .prepare(`SELECT id FROM comprobantes WHERE clave_idempotencia = ?`)
      .get(data.clave_idempotencia) as { id: number } | undefined;
    if (existing) {
      db.exec("COMMIT");
      return { id: existing.id, duplicate: true };
    }

    const selectedClient = data.cliente_id
      ? (db
          .prepare(`SELECT * FROM clientes WHERE id = ?`)
          .get(data.cliente_id) as Cliente | undefined)
      : undefined;
    if (data.cliente_id && !selectedClient) {
      throw new Error("El cliente seleccionado ya no existe");
    }
    const customerName = selectedClient?.nombre || data.cliente_nombre?.trim() || "";
    const customerDocumentType =
      selectedClient?.tipo_documento ||
      data.cliente_tipo_documento ||
      "SIN_DOCUMENTO";
    const customerDocument =
      selectedClient?.numero_documento ||
      data.cliente_numero_documento?.trim() ||
      null;
    let customerAddress =
      selectedClient?.direccion ||
      data.cliente_direccion?.trim() ||
      null;
    if (!customerName || customerName.length > 120) {
      throw new Error("Indica el nombre o razón social del cliente");
    }
    if (
      data.tipo_comprobante === "factura" &&
      (customerDocumentType !== "RUC" || !customerDocument)
    ) {
      throw new Error("La factura requiere un cliente con RUC");
    }
    if (data.detalles.length < 1 || data.detalles.length > 100) {
      throw new Error("La venta debe tener entre 1 y 100 conceptos");
    }

    const catalogItems = new Map<number, CatalogoItem>();
    const calculatedLines = data.detalles.map((line) => {
      if (line.catalogo_item_id) {
        let item = catalogItems.get(line.catalogo_item_id);
        if (!item) {
          item = db
            .prepare(`SELECT * FROM catalogo_items WHERE id = ? AND activo = 1`)
            .get(line.catalogo_item_id) as CatalogoItem | undefined;
        }
        if (!item) throw new Error("Uno de los conceptos ya no está disponible");
        catalogItems.set(item.id, item);
        return calculateBillingLine(
          { ...line, concepto: item.nombre, tipo_item: item.tipo },
          item.precio_centimos,
          line.igv_bp
        );
      }
      return calculateBillingLine({ ...line, catalogo_item_id: null, tipo_item: "manual" });
    });
    const totals = calculateBillingTotals(calculatedLines);
    const quantitiesByProduct = new Map<number, number>();
    for (const line of calculatedLines) {
      if (line.catalogo_item_id && line.tipo_item === "producto") {
        quantitiesByProduct.set(
          line.catalogo_item_id,
          (quantitiesByProduct.get(line.catalogo_item_id) || 0) + line.cantidad_milesimas
        );
      }
    }
    const stockMovements: Array<{
      itemId: number;
      quantity: number;
      stockAfter: number;
    }> = [];
    for (const [itemId, quantity] of quantitiesByProduct) {
      const item = catalogItems.get(itemId);
      if (!item || quantity > item.stock_milesimas) {
        const available = item ? item.stock_milesimas / 1000 : 0;
        throw new Error(
          `Stock insuficiente para ${item?.nombre || "el producto"}. Disponible: ${available.toFixed(3)}`
        );
      }
      const updated = db
        .prepare(
          `UPDATE catalogo_items
           SET stock_milesimas = stock_milesimas - ?
           WHERE id = ? AND tipo = 'producto' AND activo = 1
             AND stock_milesimas >= ?`
        )
        .run(quantity, itemId, quantity);
      if (Number(updated.changes) !== 1) {
        throw new Error(`Stock insuficiente para ${item.nombre}`);
      }
      stockMovements.push({
        itemId,
        quantity,
        stockAfter: item.stock_milesimas - quantity,
      });
    }

    const submittedFiscalData = {
      nombres: data.cliente_nombres?.trim() || null,
      apellido_paterno: data.cliente_apellido_paterno?.trim() || null,
      apellido_materno: data.cliente_apellido_materno?.trim() || null,
      nombre_comercial: data.cliente_nombre_comercial?.trim() || null,
      estado_contribuyente: data.cliente_estado_contribuyente?.trim() || null,
      condicion_domicilio: data.cliente_condicion_domicilio?.trim() || null,
      departamento: data.cliente_departamento?.trim() || null,
      provincia: data.cliente_provincia?.trim() || null,
      distrito: data.cliente_distrito?.trim() || null,
    };
    let linkedClientId = selectedClient?.id ?? null;
    let matchedClient: Cliente | undefined;
    if (
      !selectedClient &&
      (customerDocumentType === "DNI" || customerDocumentType === "RUC") &&
      customerDocument
    ) {
      const existingClient = db
        .prepare(
          `SELECT * FROM clientes
           WHERE tipo_documento = ? AND numero_documento = ?
           ORDER BY id LIMIT 1`
        )
        .get(customerDocumentType, customerDocument) as Cliente | undefined;
      if (existingClient) {
        matchedClient = existingClient;
        linkedClientId = Number(existingClient.id);
        customerAddress ||= existingClient.direccion;
        db.prepare(
          `UPDATE clientes
           SET nombre = ?, dni = ?, direccion = ?,
               nombres = COALESCE(?, nombres),
               apellido_paterno = COALESCE(?, apellido_paterno),
               apellido_materno = COALESCE(?, apellido_materno),
               nombre_comercial = COALESCE(?, nombre_comercial),
               estado_contribuyente = COALESCE(?, estado_contribuyente),
               condicion_domicilio = COALESCE(?, condicion_domicilio),
               departamento = COALESCE(?, departamento),
               provincia = COALESCE(?, provincia),
               distrito = COALESCE(?, distrito)
           WHERE id = ?`
        ).run(
          customerName,
          customerDocumentType === "DNI" ? customerDocument : null,
          customerAddress,
          submittedFiscalData.nombres,
          submittedFiscalData.apellido_paterno,
          submittedFiscalData.apellido_materno,
          submittedFiscalData.nombre_comercial,
          submittedFiscalData.estado_contribuyente,
          submittedFiscalData.condicion_domicilio,
          submittedFiscalData.departamento,
          submittedFiscalData.provincia,
          submittedFiscalData.distrito,
          linkedClientId
        );
      } else {
        const insertedClient = db
          .prepare(
            `INSERT INTO clientes
             (nombre, dni, tipo_documento, numero_documento, direccion,
              nombres, apellido_paterno, apellido_materno, nombre_comercial,
              estado_contribuyente, condicion_domicilio, departamento, provincia, distrito)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            customerName,
            customerDocumentType === "DNI" ? customerDocument : null,
            customerDocumentType,
            customerDocument,
            customerAddress,
            submittedFiscalData.nombres,
            submittedFiscalData.apellido_paterno,
            submittedFiscalData.apellido_materno,
            submittedFiscalData.nombre_comercial,
            submittedFiscalData.estado_contribuyente,
            submittedFiscalData.condicion_domicilio,
            submittedFiscalData.departamento,
            submittedFiscalData.provincia,
            submittedFiscalData.distrito
          );
        linkedClientId = Number(insertedClient.lastInsertRowid);
      }
    }

    const fiscalData = selectedClient
      ? {
          nombres: selectedClient.nombres,
          apellido_paterno: selectedClient.apellido_paterno,
          apellido_materno: selectedClient.apellido_materno,
          nombre_comercial: selectedClient.nombre_comercial,
          estado_contribuyente: selectedClient.estado_contribuyente,
          condicion_domicilio: selectedClient.condicion_domicilio,
          departamento: selectedClient.departamento,
          provincia: selectedClient.provincia,
          distrito: selectedClient.distrito,
        }
      : matchedClient
        ? {
            nombres: submittedFiscalData.nombres || matchedClient.nombres,
            apellido_paterno:
              submittedFiscalData.apellido_paterno || matchedClient.apellido_paterno,
            apellido_materno:
              submittedFiscalData.apellido_materno || matchedClient.apellido_materno,
            nombre_comercial:
              submittedFiscalData.nombre_comercial || matchedClient.nombre_comercial,
            estado_contribuyente:
              submittedFiscalData.estado_contribuyente || matchedClient.estado_contribuyente,
            condicion_domicilio:
              submittedFiscalData.condicion_domicilio || matchedClient.condicion_domicilio,
            departamento: submittedFiscalData.departamento || matchedClient.departamento,
            provincia: submittedFiscalData.provincia || matchedClient.provincia,
            distrito: submittedFiscalData.distrito || matchedClient.distrito,
          }
      : submittedFiscalData;
    const result = db
      .prepare(
        `INSERT INTO comprobantes
         (clave_idempotencia, tipo_comprobante, cliente_id, cliente_nombre,
          cliente_tipo_documento, cliente_numero_documento, cliente_direccion,
          cliente_nombres, cliente_apellido_paterno, cliente_apellido_materno,
          cliente_nombre_comercial, cliente_estado_contribuyente,
          cliente_condicion_domicilio, cliente_departamento, cliente_provincia,
          cliente_distrito,
          fecha_emision, subtotal_centimos, descuento_centimos, igv_centimos,
          total_centimos, creado_por)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        data.clave_idempotencia,
        data.tipo_comprobante,
        linkedClientId,
        customerName,
        customerDocumentType,
        customerDocument,
        customerAddress,
        fiscalData.nombres,
        fiscalData.apellido_paterno,
        fiscalData.apellido_materno,
        fiscalData.nombre_comercial,
        fiscalData.estado_contribuyente,
        fiscalData.condicion_domicilio,
        fiscalData.departamento,
        fiscalData.provincia,
        fiscalData.distrito,
        data.fecha_emision,
        totals.subtotal_centimos,
        totals.descuento_centimos,
        totals.igv_centimos,
        totals.total_centimos,
        data.creado_por
      );
    const id = Number(result.lastInsertRowid);
      const insertStockMovement = db.prepare(
        `INSERT INTO movimientos_inventario
         (catalogo_item_id, tipo, cantidad_milesimas, stock_resultante_milesimas,
          comprobante_id, usuario_id, motivo)
         VALUES (?, 'venta', ?, ?, ?, ?, ?)`
      );
      for (const movement of stockMovements) {
        insertStockMovement.run(
          movement.itemId,
          -movement.quantity,
          movement.stockAfter,
          id,
          data.creado_por,
          `Venta interna INT-${String(id).padStart(6, "0")}`
        );
      }
    const insertLine = db.prepare(
      `INSERT INTO comprobante_detalles
       (comprobante_id, catalogo_item_id, concepto, tipo_item, cantidad_milesimas,
        precio_unitario_centimos, bruto_centimos, descuento_bp, descuento_centimos,
        igv_bp, igv_centimos, total_centimos)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const line of calculatedLines) {
      insertLine.run(
        id,
        line.catalogo_item_id,
        line.concepto,
        line.tipo_item,
        line.cantidad_milesimas,
        line.precio_unitario_centimos,
        line.bruto_centimos,
        line.descuento_bp,
        line.descuento_centimos,
        line.igv_bp,
        line.igv_centimos,
        line.total_centimos
      );
    }
    db.prepare(
      `INSERT INTO comprobante_eventos (comprobante_id, tipo, mensaje)
       VALUES (?, 'registro_interno', 'Venta guardada como documento interno; no enviada a SUNAT')`
    ).run(id);
    db.exec("COMMIT");
    return { id, duplicate: false };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function mapComprobante(row: Record<string, unknown>): Comprobante {
  const type = row.tipo_comprobante;
  const documentType = row.cliente_tipo_documento;
  const sunatStatus = row.estado_sunat;
  if (
    (type !== "boleta" && type !== "factura") ||
    (documentType !== "DNI" && documentType !== "RUC" && documentType !== "SIN_DOCUMENTO") ||
    (sunatStatus !== "no_configurado" &&
      sunatStatus !== "pendiente" &&
      sunatStatus !== "aceptado" &&
      sunatStatus !== "rechazado" &&
      sunatStatus !== "error")
  ) {
    throw new Error("Se encontró un comprobante con datos incompatibles");
  }
  const stringOrNull = (value: unknown) =>
    value === null || value === undefined ? null : String(value);
  return {
    id: Number(row.id),
    tipo_comprobante: type,
    cliente_id: row.cliente_id === null ? null : Number(row.cliente_id),
    cliente_nombre: String(row.cliente_nombre),
    cliente_tipo_documento: documentType,
    cliente_numero_documento: stringOrNull(row.cliente_numero_documento),
    cliente_direccion: stringOrNull(row.cliente_direccion),
    cliente_nombres: stringOrNull(row.cliente_nombres),
    cliente_apellido_paterno: stringOrNull(row.cliente_apellido_paterno),
    cliente_apellido_materno: stringOrNull(row.cliente_apellido_materno),
    cliente_nombre_comercial: stringOrNull(row.cliente_nombre_comercial),
    cliente_estado_contribuyente: stringOrNull(row.cliente_estado_contribuyente),
    cliente_condicion_domicilio: stringOrNull(row.cliente_condicion_domicilio),
    cliente_departamento: stringOrNull(row.cliente_departamento),
    cliente_provincia: stringOrNull(row.cliente_provincia),
    cliente_distrito: stringOrNull(row.cliente_distrito),
    fecha_emision: String(row.fecha_emision),
    subtotal_centimos: Number(row.subtotal_centimos),
    descuento_centimos: Number(row.descuento_centimos),
    igv_centimos: Number(row.igv_centimos),
    total_centimos: Number(row.total_centimos),
    estado_registro: "interno",
    estado_sunat: sunatStatus,
    serie: stringOrNull(row.serie),
    numero_correlativo:
      row.numero_correlativo === null ? null : Number(row.numero_correlativo),
    creado_en: String(row.creado_en),
  };
}

function mapComprobanteDetalle(row: Record<string, unknown>): ComprobanteDetalle {
  const kind = row.tipo_item;
  if (kind !== "servicio" && kind !== "producto" && kind !== "manual") {
    throw new Error("Se encontró un detalle de comprobante con datos incompatibles");
  }
  return {
    id: Number(row.id),
    comprobante_id: Number(row.comprobante_id),
    catalogo_item_id:
      row.catalogo_item_id === null ? null : Number(row.catalogo_item_id),
    concepto: String(row.concepto),
    tipo_item: kind,
    cantidad_milesimas: Number(row.cantidad_milesimas),
    precio_unitario_centimos: Number(row.precio_unitario_centimos),
    bruto_centimos: Number(row.bruto_centimos),
    descuento_bp: Number(row.descuento_bp),
    descuento_centimos: Number(row.descuento_centimos),
    igv_bp: Number(row.igv_bp),
    igv_centimos: Number(row.igv_centimos),
    total_centimos: Number(row.total_centimos),
  };
}

export function listComprobantes(opts?: {
  from?: string;
  to?: string;
  tipo?: string;
  estado?: string;
  q?: string;
}): Comprobante[] {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (opts?.from) {
    clauses.push("fecha_emision >= ?");
    params.push(opts.from);
  }
  if (opts?.to) {
    clauses.push("fecha_emision <= ?");
    params.push(opts.to);
  }
  if (opts?.tipo) {
    clauses.push("tipo_comprobante = ?");
    params.push(opts.tipo);
  }
  if (opts?.estado) {
    clauses.push("estado_sunat = ?");
    params.push(opts.estado);
  }
  if (opts?.q?.trim()) {
    const like = `%${opts.q.trim()}%`;
    clauses.push("(cliente_nombre LIKE ? OR cliente_numero_documento LIKE ? OR CAST(id AS TEXT) LIKE ?)");
    params.push(like, like, like);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return getDb()
    .prepare(
      `SELECT * FROM comprobantes ${where}
       ORDER BY fecha_emision DESC, id DESC LIMIT 250`
    )
    .all(...params)
    .map((row) => mapComprobante(row));
}

export function getComprobante(id: number): Comprobante | undefined {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM comprobantes WHERE id = ?`).get(id);
  if (!row) return undefined;
  const comprobante = mapComprobante(row);
  comprobante.detalles = db
    .prepare(
      `SELECT * FROM comprobante_detalles WHERE comprobante_id = ? ORDER BY id`
    )
    .all(id)
    .map((detail) => mapComprobanteDetalle(detail));
  return comprobante;
}

export function listMascotas(opts?: {
  q?: string;
  clienteId?: number;
}): Mascota[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: (string | number)[] = [];

  if (opts?.clienteId) {
    clauses.push(`m.cliente_id = ?`);
    params.push(opts.clienteId);
  }
  if (opts?.q?.trim()) {
    clauses.push(
      `(m.nombre LIKE ? OR m.especie LIKE ? OR m.raza LIKE ? OR c.nombre LIKE ?)`
    );
    const like = `%${opts.q.trim()}%`;
    params.push(like, like, like, like);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(
      `SELECT m.*, c.nombre AS cliente_nombre, c.dni AS cliente_dni,
              c.tipo_documento AS cliente_tipo_documento,
              c.numero_documento AS cliente_numero_documento
       FROM mascotas m
       JOIN clientes c ON c.id = m.cliente_id
       ${where}
       ORDER BY m.nombre COLLATE NOCASE`
    )
    .all(...params) as Mascota[];
}

export function getMascota(id: number): Mascota | undefined {
  return getDb()
    .prepare(
      `SELECT m.*, c.nombre AS cliente_nombre, c.dni AS cliente_dni,
              c.tipo_documento AS cliente_tipo_documento,
              c.numero_documento AS cliente_numero_documento
       FROM mascotas m
       JOIN clientes c ON c.id = m.cliente_id
       WHERE m.id = ?`
    )
    .get(id) as Mascota | undefined;
}

export function createMascota(data: {
  cliente_id: number;
  nombre: string;
  especie: string;
  raza?: string;
  sexo?: string;
  fecha_nacimiento?: string;
  color?: string;
  peso_kg?: number | null;
  microchip?: string;
  notas?: string;
  importante?: string;
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO mascotas
      (cliente_id, nombre, especie, raza, sexo, fecha_nacimiento, color, peso_kg, microchip, notas, importante)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.cliente_id,
      data.nombre.trim(),
      data.especie || "perro",
      data.raza?.trim() || null,
      data.sexo || "desconocido",
      data.fecha_nacimiento || null,
      data.color?.trim() || null,
      data.peso_kg ?? null,
      data.microchip?.trim() || null,
      data.notas?.trim() || null,
      data.importante?.trim() || null
    );
  return Number(result.lastInsertRowid);
}

export function updateMascota(
  id: number,
  data: {
    cliente_id: number;
    nombre: string;
    especie: string;
    raza?: string;
    sexo?: string;
    fecha_nacimiento?: string;
    color?: string;
    peso_kg?: number | null;
    microchip?: string;
    activo?: number;
    notas?: string;
    importante?: string;
  }
) {
  getDb()
    .prepare(
      `UPDATE mascotas SET
         cliente_id = ?,
         nombre = ?,
         especie = ?,
         raza = ?,
         sexo = ?,
         fecha_nacimiento = ?,
         color = ?,
         peso_kg = ?,
         microchip = ?,
         activo = ?,
         notas = ?,
         importante = ?
       WHERE id = ?`
    )
    .run(
      data.cliente_id,
      data.nombre.trim(),
      data.especie || "perro",
      data.raza?.trim() || null,
      data.sexo || "desconocido",
      data.fecha_nacimiento || null,
      data.color?.trim() || null,
      data.peso_kg ?? null,
      data.microchip?.trim() || null,
      data.activo ?? 1,
      data.notas?.trim() || null,
      data.importante?.trim() || null,
      id
    );
}

export function deleteMascota(id: number) {
  getDb().prepare(`DELETE FROM mascotas WHERE id = ?`).run(id);
}

export function listCitas(opts?: {
  from?: string;
  to?: string;
  fecha?: string;
}): Cita[] {
  const db = getDb();
  const clauses: string[] = [];
  const params: string[] = [];

  if (opts?.fecha) {
    clauses.push(`ci.fecha = ?`);
    params.push(opts.fecha);
  }
  if (opts?.from) {
    clauses.push(`ci.fecha >= ?`);
    params.push(opts.from);
  }
  if (opts?.to) {
    clauses.push(`ci.fecha <= ?`);
    params.push(opts.to);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(
      `SELECT ci.*,
              m.nombre AS mascota_nombre,
              m.especie,
              c.nombre AS cliente_nombre,
              c.telefono AS cliente_telefono
       FROM citas ci
       JOIN mascotas m ON m.id = ci.mascota_id
       JOIN clientes c ON c.id = m.cliente_id
       ${where}
       ORDER BY ci.fecha, ci.hora`
    )
    .all(...params) as Cita[];
}

export function createCita(data: {
  mascota_id: number;
  tipo: Cita["tipo"];
  fecha: string;
  hora: string;
  motivo: string;
  estado?: string;
  veterinario?: string;
  notas?: string;
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO citas (mascota_id, tipo, fecha, hora, motivo, estado, veterinario, notas)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.mascota_id,
      data.tipo,
      data.fecha,
      data.hora,
      data.motivo.trim(),
      data.estado || "programada",
      data.veterinario?.trim() || null,
      data.notas?.trim() || null
    );
  return Number(result.lastInsertRowid);
}

export function updateCita(
  id: number,
  data: {
    mascota_id: number;
    tipo: Cita["tipo"];
    fecha: string;
    hora: string;
    motivo: string;
    estado: string;
    veterinario?: string;
    notas?: string;
  }
) {
  getDb()
    .prepare(
      `UPDATE citas SET
         mascota_id = ?,
         tipo = ?,
         fecha = ?,
         hora = ?,
         motivo = ?,
         estado = ?,
         veterinario = ?,
         notas = ?
       WHERE id = ?`
    )
    .run(
      data.mascota_id,
      data.tipo,
      data.fecha,
      data.hora,
      data.motivo.trim(),
      data.estado,
      data.veterinario?.trim() || null,
      data.notas?.trim() || null,
      id
    );
}

export function deleteCita(id: number) {
  getDb().prepare(`DELETE FROM citas WHERE id = ?`).run(id);
}

export function listHistorial(mascotaId?: number): Historial[] {
  const db = getDb();
  if (mascotaId) {
    return db
      .prepare(
        `SELECT h.*, m.nombre AS mascota_nombre, c.nombre AS cliente_nombre,
                c.tipo_documento AS cliente_tipo_documento,
                c.numero_documento AS cliente_numero_documento
         FROM historial_clinico h
         JOIN mascotas m ON m.id = h.mascota_id
         JOIN clientes c ON c.id = m.cliente_id
         WHERE h.mascota_id = ?
         ORDER BY h.fecha DESC, h.id DESC`
      )
      .all(mascotaId) as Historial[];
  }
  return db
    .prepare(
      `SELECT h.*, m.nombre AS mascota_nombre, c.nombre AS cliente_nombre,
              c.tipo_documento AS cliente_tipo_documento,
              c.numero_documento AS cliente_numero_documento
       FROM historial_clinico h
       JOIN mascotas m ON m.id = h.mascota_id
       JOIN clientes c ON c.id = m.cliente_id
       ORDER BY h.fecha DESC, h.id DESC
       LIMIT 100`
    )
    .all() as Historial[];
}

export function createHistorial(data: {
  mascota_id: number;
  fecha: string;
  tipo: string;
  motivo_consulta?: string;
  anamnesis?: string;
  temperatura_c?: number | null;
  fc_lpm?: number | null;
  fr_rpm?: number | null;
  estado_hidratacion?: string;
  mucosas?: string;
  tllc_seg?: number | null;
  condicion_corporal?: string;
  hallazgos?: string;
  examenes_complementarios?: string;
  diagnostico?: string;
  tratamiento?: string;
  evolucion_observaciones?: string;
  pronostico?: string;
  peso_kg?: number | null;
  notas?: string;
  veterinario?: string;
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO historial_clinico
       (mascota_id, fecha, tipo, motivo_consulta, anamnesis, temperatura_c,
        fc_lpm, fr_rpm, estado_hidratacion, mucosas, tllc_seg, condicion_corporal,
        hallazgos, examenes_complementarios, diagnostico, tratamiento,
        evolucion_observaciones, pronostico, peso_kg, notas, veterinario)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.mascota_id,
      data.fecha,
      data.tipo || "consulta",
      data.motivo_consulta?.trim() || null,
      data.anamnesis?.trim() || null,
      data.temperatura_c ?? null,
      data.fc_lpm ?? null,
      data.fr_rpm ?? null,
      data.estado_hidratacion?.trim() || null,
      data.mucosas?.trim() || null,
      data.tllc_seg ?? null,
      data.condicion_corporal?.trim() || null,
      data.hallazgos?.trim() || null,
      data.examenes_complementarios?.trim() || null,
      data.diagnostico?.trim() || null,
      data.tratamiento?.trim() || null,
      data.evolucion_observaciones?.trim() || null,
      data.pronostico?.trim() || null,
      data.peso_kg ?? null,
      data.notas?.trim() || null,
      data.veterinario?.trim() || null
    );
  return Number(result.lastInsertRowid);
}

export function deleteHistorial(id: number) {
  getDb().prepare(`DELETE FROM historial_clinico WHERE id = ?`).run(id);
}

export function listPendientes(includeDone = false): Pendiente[] {
  const db = getDb();
  const where = includeDone ? "" : `WHERE p.estado != 'hecho'`;
  return db
    .prepare(
      `SELECT p.*,
              m.nombre AS mascota_nombre,
              c.nombre AS cliente_nombre
       FROM pendientes p
       LEFT JOIN mascotas m ON m.id = p.mascota_id
       LEFT JOIN clientes c ON c.id = p.cliente_id
       ${where}
       ORDER BY
         CASE p.prioridad WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END,
         COALESCE(p.fecha_limite, '9999-12-31'),
         p.id DESC`
    )
    .all() as Pendiente[];
}

export function createPendiente(data: {
  titulo: string;
  descripcion?: string;
  fecha_limite?: string;
  prioridad?: string;
  estado?: string;
  mascota_id?: number | null;
  cliente_id?: number | null;
}) {
  const result = getDb()
    .prepare(
      `INSERT INTO pendientes
       (titulo, descripcion, fecha_limite, prioridad, estado, mascota_id, cliente_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      data.titulo.trim(),
      data.descripcion?.trim() || null,
      data.fecha_limite || null,
      data.prioridad || "media",
      data.estado || "pendiente",
      data.mascota_id ?? null,
      data.cliente_id ?? null
    );
  return Number(result.lastInsertRowid);
}

export function updatePendiente(
  id: number,
  data: {
    titulo: string;
    descripcion?: string;
    fecha_limite?: string;
    prioridad: string;
    estado: string;
    mascota_id?: number | null;
    cliente_id?: number | null;
  }
) {
  getDb()
    .prepare(
      `UPDATE pendientes SET
         titulo = ?,
         descripcion = ?,
         fecha_limite = ?,
         prioridad = ?,
         estado = ?,
         mascota_id = ?,
         cliente_id = ?
       WHERE id = ?`
    )
    .run(
      data.titulo.trim(),
      data.descripcion?.trim() || null,
      data.fecha_limite || null,
      data.prioridad,
      data.estado,
      data.mascota_id ?? null,
      data.cliente_id ?? null,
      id
    );
}

export function deletePendiente(id: number) {
  getDb().prepare(`DELETE FROM pendientes WHERE id = ?`).run(id);
}

export function getDashboardStats() {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  const clientes = (
    db.prepare(`SELECT COUNT(*) AS n FROM clientes`).get() as { n: number }
  ).n;
  const mascotas = (
    db.prepare(`SELECT COUNT(*) AS n FROM mascotas WHERE activo = 1`).get() as {
      n: number;
    }
  ).n;
  const citasHoy = (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM citas
         WHERE fecha = ? AND estado NOT IN ('cancelada','no_asistio')`
      )
      .get(today) as { n: number }
  ).n;
  const pendientes = (
    db
      .prepare(`SELECT COUNT(*) AS n FROM pendientes WHERE estado != 'hecho'`)
      .get() as { n: number }
  ).n;

  return { clientes, mascotas, citasHoy, pendientes, today };
}
