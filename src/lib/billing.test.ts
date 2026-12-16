import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { calculateBillingLine, calculateBillingTotals, validatePeruDocument } from "./billing";
import { parseBillingSubmission } from "./billing-validation";
import { backupDatabase, backupSunatArtifacts } from "./database-backup";

type DbModule = typeof import("./db");
type QueriesModule = typeof import("./queries");
type TaxConfigModule = typeof import("./tax-config");
let getDb: DbModule["getDb"];
let createComprobante: QueriesModule["createComprobante"];
let getComprobante: QueriesModule["getComprobante"];
let recordInventoryMovement: QueriesModule["recordInventoryMovement"];
let saveCatalogoItem: QueriesModule["saveCatalogoItem"];
let createEmisor: TaxConfigModule["createEmisor"];
let createSerie: TaxConfigModule["createSerie"];
let listEmisores: TaxConfigModule["listEmisores"];
let listSeries: TaxConfigModule["listSeries"];
let parseEmisorInput: TaxConfigModule["parseEmisorInput"];
let parseSerieInput: TaxConfigModule["parseSerieInput"];
let updateEmisor: TaxConfigModule["updateEmisor"];
let listSunatArtifacts: typeof import("./sunat-artifacts")["listSunatArtifacts"];
let readSunatArtifact: typeof import("./sunat-artifacts")["readSunatArtifact"];
let saveSunatArtifact: typeof import("./sunat-artifacts")["saveSunatArtifact"];

let originalDirectory = "";
let temporaryDirectory = "";
let userId = 0;
let clientId = 0;
let catalogItemId = 0;

before(async () => {
  originalDirectory = process.cwd();
  temporaryDirectory = mkdtempSync(path.join(tmpdir(), "veterinaria-billing-"));
  process.chdir(temporaryDirectory);
  mkdirSync(path.join(temporaryDirectory, "data"), { recursive: true });
  const legacyDb = new DatabaseSync(path.join(temporaryDirectory, "data", "veterinaria.db"));
  legacyDb.exec(`
    CREATE TABLE clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      dni TEXT,
      telefono TEXT,
      email TEXT,
      direccion TEXT,
      notas TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO clientes (nombre, dni, telefono, email)
    VALUES ('Cliente heredado', '12345678', '999111222', 'legacy@example.com');
    CREATE TABLE catalogo_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT NOT NULL,
      descripcion TEXT,
      precio_centimos INTEGER NOT NULL,
      tasa_igv_bp INTEGER NOT NULL DEFAULT 1800,
      activo INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO catalogo_items (nombre, tipo, precio_centimos)
    VALUES ('Producto heredado', 'producto', 1000);
    CREATE TABLE comprobantes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clave_idempotencia TEXT NOT NULL UNIQUE,
      tipo_comprobante TEXT NOT NULL CHECK (tipo_comprobante IN ('boleta','factura')),
      cliente_id INTEGER,
      cliente_nombre TEXT NOT NULL,
      cliente_tipo_documento TEXT NOT NULL,
      cliente_numero_documento TEXT,
      cliente_direccion TEXT,
      fecha_emision TEXT NOT NULL,
      subtotal_centimos INTEGER NOT NULL,
      descuento_centimos INTEGER NOT NULL,
      igv_centimos INTEGER NOT NULL,
      total_centimos INTEGER NOT NULL,
      estado_registro TEXT NOT NULL DEFAULT 'interno',
      estado_sunat TEXT NOT NULL DEFAULT 'no_configurado',
      serie TEXT,
      numero_correlativo INTEGER,
      xml_path TEXT,
      pdf_path TEXT,
      respuesta_sunat_json TEXT,
      constancia_path TEXT,
      creado_por INTEGER,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    INSERT INTO comprobantes
      (clave_idempotencia, tipo_comprobante, cliente_id, cliente_nombre,
       cliente_tipo_documento, cliente_numero_documento, fecha_emision,
       subtotal_centimos, descuento_centimos, igv_centimos, total_centimos)
    VALUES
      ('legacy-receipt', 'boleta', 1, 'Cliente heredado', 'DNI', '12345678',
       '2026-10-20', 1000, 0, 180, 1180);
  `);
  legacyDb.close();
  ({ getDb } = await import("./db"));
  ({
    createComprobante,
    getComprobante,
    recordInventoryMovement,
    saveCatalogoItem,
  } = await import("./queries"));
  ({
    listSunatArtifacts,
    readSunatArtifact,
    saveSunatArtifact,
  } = await import("./sunat-artifacts"));
  ({
    createEmisor,
    createSerie,
    listEmisores,
    listSeries,
    parseEmisorInput,
    parseSerieInput,
    updateEmisor,
  } = await import("./tax-config"));
  const db = getDb();
  const migratedClient = db
    .prepare(
      `SELECT tipo_documento, numero_documento, dni, nombres, estado_contribuyente
       FROM clientes WHERE id = 1`
    )
    .get() as {
      tipo_documento: string;
      numero_documento: string;
      dni: string;
      nombres: string | null;
      estado_contribuyente: string | null;
    };
  assert.deepEqual({ ...migratedClient }, {
    tipo_documento: "DNI",
    numero_documento: "12345678",
    dni: "12345678",
    nombres: null,
    estado_contribuyente: null,
  });
  const migratedProduct = db
    .prepare(`SELECT codigo, stock_milesimas, unidad_medida FROM catalogo_items WHERE id = 1`)
    .get() as { codigo: string | null; stock_milesimas: number; unidad_medida: string };
  assert.deepEqual({ ...migratedProduct }, {
    codigo: null,
    stock_milesimas: 0,
    unidad_medida: "unidad",
  });
  const legacyReceipt = db
    .prepare(
      `SELECT cliente_nombre, cliente_tipo_documento, cliente_numero_documento,
              cliente_nombre_comercial, cliente_estado_contribuyente
       FROM comprobantes WHERE clave_idempotencia = 'legacy-receipt'`
    )
    .get() as {
      cliente_nombre: string;
      cliente_tipo_documento: string;
      cliente_numero_documento: string;
      cliente_nombre_comercial: string | null;
      cliente_estado_contribuyente: string | null;
    };
  assert.deepEqual({ ...legacyReceipt }, {
    cliente_nombre: "Cliente heredado",
    cliente_tipo_documento: "DNI",
    cliente_numero_documento: "12345678",
    cliente_nombre_comercial: null,
    cliente_estado_contribuyente: null,
  });
  const user = db
    .prepare(
      `INSERT INTO usuarios (username, password_hash, nombre, rol)
       VALUES ('billing-test', 'not-used', 'Pruebas', 'admin')`
    )
    .run();
  userId = Number(user.lastInsertRowid);
  const client = db
    .prepare(
      `INSERT INTO clientes
       (nombre, tipo_documento, numero_documento, telefono, email)
       VALUES ('Cliente de prueba', 'RUC', '20123456789', '999111222', 'test@example.com')`
    )
    .run();
  clientId = Number(client.lastInsertRowid);
  catalogItemId = saveCatalogoItem({
    nombre: "Consulta",
    tipo: "servicio",
    precio_centimos: 5000,
    tasa_igv_bp: 1800,
  });
});

after(() => {
  getDb().close();
  process.chdir(originalDirectory);
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("calcula descuento e IGV en centavos sin errores de coma flotante", () => {
  const line = calculateBillingLine({
    concepto: "Consulta",
    tipo_item: "manual",
    cantidad: 2,
    precio_unitario: 30,
    descuento_porcentaje: 10,
    igv_bp: 1800,
  });
  assert.deepEqual(
    {
      gross: line.bruto_centimos,
      discount: line.descuento_centimos,
      tax: line.igv_centimos,
      total: line.total_centimos,
    },
    { gross: 6000, discount: 600, tax: 972, total: 6372 }
  );
  assert.deepEqual(calculateBillingTotals([line]), {
    subtotal_centimos: 6000,
    descuento_centimos: 600,
    igv_centimos: 972,
    total_centimos: 6372,
  });
});

test("valida documentos peruanos sin asumir una fuente de consulta", () => {
  assert.equal(validatePeruDocument("DNI", "12345678"), null);
  assert.equal(validatePeruDocument("RUC", "20123456789"), null);
  assert.equal(validatePeruDocument("RUC", "123"), "El RUC debe tener 11 dígitos");
});

test("valida y conserva los datos fiscales enviados al registrar una factura", () => {
  const submission = {
    clave_idempotencia: "billing-validation-fiscal-data",
    tipo_comprobante: "factura",
    cliente_nombre: "Empresa de prueba S.A.C.",
    cliente_tipo_documento: "RUC",
    cliente_numero_documento: "20123456789",
    cliente_estado_contribuyente: "ACTIVO",
    cliente_condicion_domicilio: "HABIDO",
    cliente_distrito: "Miraflores",
    fecha_emision: "2026-10-21",
    detalles: [
      {
        concepto: "Consulta",
        tipo_item: "servicio",
        cantidad: 1,
        precio_unitario: 50,
        descuento_porcentaje: 0,
        igv_bp: 1800,
      },
    ],
  };
  const parsed = parseBillingSubmission(submission);
  assert.equal(parsed.cliente_estado_contribuyente, "ACTIVO");
  assert.equal(parsed.cliente_condicion_domicilio, "HABIDO");
  assert.equal(parsed.cliente_distrito, "Miraflores");
  assert.throws(
    () =>
      parseBillingSubmission({
        ...submission,
        cliente_distrito: "x".repeat(101),
      }),
    /máximo de 100 caracteres/
  );
});

test("persiste la venta internamente e impide duplicarla al reintentar", () => {
  const submission = {
    clave_idempotencia: "test-idempotency-0001",
    tipo_comprobante: "factura" as const,
    cliente_id: clientId,
    fecha_emision: "2026-10-21",
    creado_por: userId,
    detalles: [
      {
        catalogo_item_id: catalogItemId,
        concepto: "precio enviado por cliente ignorado",
        tipo_item: "manual" as const,
        cantidad: 1,
        precio_unitario: 0,
        descuento_porcentaje: 0,
        igv_bp: 0,
      },
    ],
  };
  const first = createComprobante(submission);
  const retry = createComprobante(submission);
  assert.equal(first.duplicate, false);
  assert.deepEqual(retry, { id: first.id, duplicate: true });

  const saved = getComprobante(first.id);
  assert.equal(saved?.estado_registro, "interno");
  assert.equal(saved?.estado_sunat, "no_configurado");
  assert.equal(saved?.total_centimos, 5000);
  assert.equal(saved?.detalles?.[0]?.precio_unitario_centimos, 5000);

  assert.throws(
    () =>
      createComprobante({
        ...submission,
        clave_idempotencia: "test-idempotency-0002",
        detalles: [{ ...submission.detalles[0], catalogo_item_id: 99999 }],
      }),
    /conceptos ya no está disponible/
  );
  const count = getDb()
    .prepare(`SELECT COUNT(*) AS count FROM comprobantes`)
    .get() as { count: number };
  assert.equal(count.count, 2);
});

test("aplica el IGV elegido al agregar cada concepto de catálogo", () => {
  const result = createComprobante({
    clave_idempotencia: "test-catalog-item-selected-tax",
    tipo_comprobante: "factura",
    cliente_id: clientId,
    fecha_emision: "2026-10-22",
    creado_por: userId,
    detalles: [
      {
        catalogo_item_id: catalogItemId,
        concepto: "Consulta",
        tipo_item: "servicio",
        cantidad: 1,
        precio_unitario: 50,
        descuento_porcentaje: 0,
        igv_bp: 800,
      },
    ],
  });
  const saved = getComprobante(result.id);
  assert.equal(saved?.total_centimos, 5400);
  assert.equal(saved?.detalles?.[0]?.igv_bp, 800);
  assert.equal(saved?.detalles?.[0]?.igv_centimos, 400);
});

test("conserva la tasa histórica del catálogo si se actualiza sin enviar IGV", () => {
  saveCatalogoItem({
    id: catalogItemId,
    nombre: "Consulta",
    tipo: "servicio",
    precio_centimos: 5000,
  });
  const item = getDb()
    .prepare(`SELECT tasa_igv_bp FROM catalogo_items WHERE id = ?`)
    .get(catalogItemId) as { tasa_igv_bp: number };
  assert.equal(item.tasa_igv_bp, 1800);
});

test("guarda los datos fiscales del cliente y los conserva como snapshot de la venta", () => {
  const result = createComprobante({
    clave_idempotencia: "test-idempotency-ruc-customer",
    tipo_comprobante: "factura",
    cliente_nombre: "Empresa de prueba S.A.C.",
    cliente_tipo_documento: "RUC",
    cliente_numero_documento: "20444444444",
    cliente_direccion: "Av. Central 123",
    cliente_nombre_comercial: "Empresa de prueba",
    cliente_estado_contribuyente: "ACTIVO",
    cliente_condicion_domicilio: "HABIDO",
    cliente_departamento: "Lima",
    cliente_provincia: "Lima",
    cliente_distrito: "Miraflores",
    fecha_emision: "2026-10-22",
    creado_por: userId,
    detalles: [
      {
        catalogo_item_id: catalogItemId,
        concepto: "Consulta",
        tipo_item: "servicio",
        cantidad: 1,
        precio_unitario: 50,
        descuento_porcentaje: 0,
        igv_bp: 1800,
      },
    ],
  });

  const receipt = getComprobante(result.id);
  const receiptClientId = receipt?.cliente_id;
  if (typeof receiptClientId !== "number") {
    throw new Error("La venta no quedó vinculada al cliente creado");
  }
  assert.equal(receipt?.cliente_nombre_comercial, "Empresa de prueba");
  assert.equal(receipt?.cliente_estado_contribuyente, "ACTIVO");
  assert.equal(receipt?.cliente_departamento, "Lima");

  const savedClient = getDb()
    .prepare(
      `SELECT nombre, tipo_documento, numero_documento, nombre_comercial,
              estado_contribuyente, distrito
       FROM clientes WHERE id = ?`
    )
    .get(receiptClientId) as {
      nombre: string;
      tipo_documento: string;
      numero_documento: string;
      nombre_comercial: string | null;
      estado_contribuyente: string | null;
      distrito: string | null;
    };
  assert.deepEqual({ ...savedClient }, {
    nombre: "Empresa de prueba S.A.C.",
    tipo_documento: "RUC",
    numero_documento: "20444444444",
    nombre_comercial: "Empresa de prueba",
    estado_contribuyente: "ACTIVO",
    distrito: "Miraflores",
  });

  const refreshed = createComprobante({
    clave_idempotencia: "test-idempotency-ruc-customer-refresh",
    tipo_comprobante: "factura",
    cliente_nombre: "Empresa actualizada S.A.C.",
    cliente_tipo_documento: "RUC",
    cliente_numero_documento: "20444444444",
    cliente_estado_contribuyente: "BAJA",
    fecha_emision: "2026-10-23",
    creado_por: userId,
    detalles: [
      {
        catalogo_item_id: catalogItemId,
        concepto: "Consulta",
        tipo_item: "servicio",
        cantidad: 1,
        precio_unitario: 50,
        descuento_porcentaje: 0,
        igv_bp: 1800,
      },
    ],
  });
  const refreshedReceipt = getComprobante(refreshed.id);
  assert.equal(refreshedReceipt?.cliente_id, receiptClientId);
  assert.equal(refreshedReceipt?.cliente_nombre, "Empresa actualizada S.A.C.");
  assert.equal(refreshedReceipt?.cliente_estado_contribuyente, "BAJA");
  assert.equal(refreshedReceipt?.cliente_nombre_comercial, "Empresa de prueba");
  assert.equal(refreshedReceipt?.cliente_departamento, "Lima");
  const updatedName = getDb()
    .prepare(`SELECT nombre FROM clientes WHERE id = ?`)
    .get(receiptClientId) as { nombre: string };
  assert.equal(updatedName.nombre, "Empresa actualizada S.A.C.");
});

test("genera un respaldo SQLite consistente que incluye los comprobantes", async () => {
  const source = path.join(temporaryDirectory, "data", "veterinaria.db");
  const destination = path.join(temporaryDirectory, "backup.db");
  const originalCount = getDb()
    .prepare(`SELECT COUNT(*) AS count FROM comprobantes`)
    .get() as { count: number };
  const pageCount = await backupDatabase(source, destination);
  assert.ok(pageCount > 0);
  const backupDb = new DatabaseSync(destination, { readOnly: true });
  const copied = backupDb
    .prepare(`SELECT COUNT(*) AS count FROM comprobantes`)
    .get() as { count: number };
  backupDb.close();
  assert.equal(copied.count, originalCount.count);
});

test("descuenta stock en ventas de productos y audita ajustes manuales", () => {
  const productId = saveCatalogoItem({
    nombre: "Alimento",
    tipo: "producto",
    codigo: "ALIMENTO-01",
    precio_centimos: 1200,
    tasa_igv_bp: 1800,
    unidad_medida: "bolsa",
    stock_milesimas: 2500,
    creado_por: userId,
  });
  const savedProductDetails = getDb()
    .prepare(`SELECT codigo, unidad_medida FROM catalogo_items WHERE id = ?`)
    .get(productId) as { codigo: string; unidad_medida: string };
  assert.deepEqual({ ...savedProductDetails }, {
    codigo: "ALIMENTO-01",
    unidad_medida: "bolsa",
  });
  assert.throws(
    () =>
      saveCatalogoItem({
        nombre: "Alimento duplicado",
        tipo: "producto",
        codigo: "alimento-01",
        precio_centimos: 1200,
        tasa_igv_bp: 1800,
      }),
    /código ya está registrado/
  );
  const submission = {
    clave_idempotencia: "test-inventory-sale-0001",
    tipo_comprobante: "boleta" as const,
    cliente_id: clientId,
    fecha_emision: "2026-10-24",
    creado_por: userId,
    detalles: [
      {
        catalogo_item_id: productId,
        concepto: "Alimento",
        tipo_item: "producto" as const,
        cantidad: 1.5,
        precio_unitario: 12,
        descuento_porcentaje: 0,
        igv_bp: 1800,
      },
    ],
  };
  const sale = createComprobante(submission);
  assert.equal(createComprobante(submission).duplicate, true);

  const initialStock = getDb()
    .prepare(`SELECT stock_milesimas FROM catalogo_items WHERE id = ?`)
    .get(productId) as { stock_milesimas: number };
  assert.equal(initialStock.stock_milesimas, 1000);
  const saleMovements = getDb()
    .prepare(
      `SELECT tipo, cantidad_milesimas, stock_resultante_milesimas, comprobante_id
       FROM movimientos_inventario WHERE catalogo_item_id = ? ORDER BY id`
    )
    .all(productId)
    .map((row) => ({ ...(row as {
      tipo: string;
      cantidad_milesimas: number;
      stock_resultante_milesimas: number;
      comprobante_id: number | null;
    }) }));
  assert.deepEqual(saleMovements, [
    {
      tipo: "ingreso_inicial",
      cantidad_milesimas: 2500,
      stock_resultante_milesimas: 2500,
      comprobante_id: null,
    },
    {
      tipo: "venta",
      cantidad_milesimas: -1500,
      stock_resultante_milesimas: 1000,
      comprobante_id: sale.id,
    },
  ]);

  assert.deepEqual(
    recordInventoryMovement({
      catalogo_item_id: productId,
      tipo: "entrada",
      cantidad_milesimas: 500,
      motivo: "Reposición",
      usuario_id: userId,
    }),
    { stock_milesimas: 1500 }
  );
  assert.throws(
    () =>
      recordInventoryMovement({
        catalogo_item_id: productId,
        tipo: "salida",
        cantidad_milesimas: 2000,
        motivo: "Merma",
        usuario_id: userId,
      }),
    /Stock insuficiente/
  );
  assert.throws(
    () =>
      createComprobante({
        ...submission,
        clave_idempotencia: "test-inventory-sale-insufficient",
        detalles: [
          ...submission.detalles,
          { ...submission.detalles[0], cantidad: 0.8 },
        ],
      }),
    /Stock insuficiente/
  );
  const unchangedStock = getDb()
    .prepare(`SELECT stock_milesimas FROM catalogo_items WHERE id = ?`)
    .get(productId) as { stock_milesimas: number };
  assert.equal(unchangedStock.stock_milesimas, 1500);
  const failedSale = getDb()
    .prepare(`SELECT id FROM comprobantes WHERE clave_idempotencia = ?`)
    .get("test-inventory-sale-insufficient");
  assert.equal(failedSale, undefined);
});

test("guarda archivos tributarios en almacenamiento privado y verifica su integridad", () => {
  const saved = saveSunatArtifact({
    comprobanteId: 1,
    tipo: "xml_original",
    contenido: "<Invoice>base</Invoice>",
    tipoMime: "application/xml",
  });
  const loaded = readSunatArtifact(saved.id);
  assert.equal(loaded.contenido.toString("utf8"), "<Invoice>base</Invoice>");
  assert.equal(loaded.artifact.sha256, saved.sha256);
  assert.deepEqual(
    listSunatArtifacts(1).map(({ tipo, bytes }) => ({ tipo, bytes })),
    [{ tipo: "xml_original", bytes: Buffer.byteLength("<Invoice>base</Invoice>") }]
  );
  const artifactsBackup = path.join(temporaryDirectory, "artifacts-backup");
  assert.equal(
    backupSunatArtifacts(
      path.join(temporaryDirectory, "data", "sunat-artifacts"),
      artifactsBackup
    ),
    1
  );
  const artifactPath = getDb()
    .prepare(`SELECT ruta_relativa FROM sunat_archivos WHERE id = ?`)
    .get(saved.id) as { ruta_relativa: string };
  assert.equal(
    readFileSync(
      path.join(
        artifactsBackup,
        path.basename(path.dirname(artifactPath.ruta_relativa)),
        path.basename(artifactPath.ruta_relativa)
      )
    ).toString("utf8"),
    "<Invoice>base</Invoice>"
  );
  getDb()
    .prepare(`UPDATE sunat_archivos SET ruta_relativa = ? WHERE id = ?`)
    .run("sunat-artifacts/../fuera.bin", saved.id);
  assert.throws(() => readSunatArtifact(saved.id), /Ruta de archivo SUNAT inválida/);
  assert.throws(
    () =>
      saveSunatArtifact({
        comprobanteId: 99999,
        tipo: "cdr",
        contenido: Buffer.from("CDR"),
        tipoMime: "application/zip",
      }),
    /FOREIGN KEY/
  );
});

test("mantiene emisores separados y sus series al cambiar de RUC", () => {
  const firstEmitter = parseEmisorInput({
    ruc: "10123456789",
    razon_social: "Veterinaria Portella E.I.R.L.",
    direccion: "Dirección fiscal 1",
    regimen_tributario: "RMT",
    ambiente: "pruebas",
  });
  const firstId = createEmisor(firstEmitter);
  const seriesInput = parseSerieInput({
    emisor_id: firstId,
    tipo_comprobante: "factura",
    serie: "F001",
    siguiente_correlativo: 1,
  });
  createSerie(seriesInput);

  updateEmisor(firstId, { ...firstEmitter, activo: 0 });
  const secondId = createEmisor(parseEmisorInput({
    ruc: "20123456789",
    razon_social: "Veterinaria Portella S.A.C.",
    direccion: "Dirección fiscal 2",
    regimen_tributario: "RMT",
    ambiente: "pruebas",
  }));

  assert.deepEqual(
    listEmisores().map(({ ruc, activo }) => ({ ruc, activo })),
    [
      { ruc: "20123456789", activo: 1 },
      { ruc: "10123456789", activo: 0 },
    ]
  );
  assert.equal(listSeries()[0]?.emisor_id, firstId);
  assert.notEqual(firstId, secondId);
  assert.throws(
    () => parseSerieInput({
      emisor_id: firstId,
      tipo_comprobante: "factura",
      serie: "F001",
      siguiente_correlativo: 0,
    }),
    /entero positivo/
  );
});
