import { DatabaseSync } from "node:sqlite";
import fs from "fs";
import path from "path";

const dataDir = path.join(process.cwd(), "data");
const dbPath = path.join(dataDir, "veterinaria.db");

let db: DatabaseSync | null = null;

export function getDb() {
  if (db) return db;

  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  db = new DatabaseSync(dbPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
}

function migrateUsuariosRoles(database: DatabaseSync) {
  const info = database
    .prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='usuarios'`)
    .get() as { sql?: string } | undefined;
  if (!info?.sql) return;
  if (info.sql.includes("'veterinario'") && info.sql.includes("'asistente'")) {
    return;
  }

  database.exec(`
    CREATE TABLE usuarios_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      nombre TEXT NOT NULL,
      rol TEXT NOT NULL DEFAULT 'asistente'
        CHECK (rol IN ('admin','veterinario','asistente')),
      activo INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    INSERT INTO usuarios_new (id, username, password_hash, nombre, rol, activo, creado_en)
    SELECT
      id,
      username,
      password_hash,
      nombre,
      CASE
        WHEN rol = 'staff' THEN 'asistente'
        WHEN rol IN ('admin','veterinario','asistente') THEN rol
        ELSE 'asistente'
      END,
      activo,
      creado_en
    FROM usuarios;

    DROP TABLE usuarios;
    ALTER TABLE usuarios_new RENAME TO usuarios;
  `);
}

function migrate(database: DatabaseSync) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS clientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      dni TEXT,
      telefono TEXT,
      email TEXT,
      direccion TEXT,
      notas TEXT,
      nombres TEXT,
      apellido_paterno TEXT,
      apellido_materno TEXT,
      nombre_comercial TEXT,
      estado_contribuyente TEXT,
      condicion_domicilio TEXT,
      departamento TEXT,
      provincia TEXT,
      distrito TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS mascotas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cliente_id INTEGER NOT NULL,
      nombre TEXT NOT NULL,
      especie TEXT NOT NULL DEFAULT 'perro',
      raza TEXT,
      sexo TEXT CHECK (sexo IN ('macho','hembra','desconocido')) DEFAULT 'desconocido',
      fecha_nacimiento TEXT,
      color TEXT,
      peso_kg REAL,
      microchip TEXT,
      activo INTEGER NOT NULL DEFAULT 1,
      notas TEXT,
      importante TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS citas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mascota_id INTEGER NOT NULL,
      tipo TEXT NOT NULL DEFAULT 'medica',
      fecha TEXT NOT NULL,
      hora TEXT NOT NULL,
      motivo TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'programada'
        CHECK (estado IN ('programada','confirmada','en_curso','completada','cancelada','no_asistio')),
      veterinario TEXT,
      notas TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (mascota_id) REFERENCES mascotas(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS historial_clinico (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mascota_id INTEGER NOT NULL,
      fecha TEXT NOT NULL DEFAULT (date('now','localtime')),
      tipo TEXT NOT NULL DEFAULT 'consulta'
        CHECK (tipo IN ('consulta','vacuna','cirugia','laboratorio','desparasitacion','urgencia','otro')),
      motivo_consulta TEXT,
      anamnesis TEXT,
      temperatura_c REAL,
      fc_lpm REAL,
      fr_rpm REAL,
      estado_hidratacion TEXT,
      mucosas TEXT,
      tllc_seg REAL,
      condicion_corporal TEXT,
      hallazgos TEXT,
      examenes_complementarios TEXT,
      diagnostico TEXT,
      tratamiento TEXT,
      evolucion_observaciones TEXT,
      pronostico TEXT,
      peso_kg REAL,
      notas TEXT,
      veterinario TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (mascota_id) REFERENCES mascotas(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS pendientes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      titulo TEXT NOT NULL,
      descripcion TEXT,
      fecha_limite TEXT,
      prioridad TEXT NOT NULL DEFAULT 'media'
        CHECK (prioridad IN ('baja','media','alta')),
      estado TEXT NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente','en_progreso','hecho')),
      mascota_id INTEGER,
      cliente_id INTEGER,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      FOREIGN KEY (mascota_id) REFERENCES mascotas(id) ON DELETE SET NULL,
      FOREIGN KEY (cliente_id) REFERENCES clientes(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      nombre TEXT NOT NULL,
      rol TEXT NOT NULL DEFAULT 'asistente'
        CHECK (rol IN ('admin','veterinario','asistente')),
      activo INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS catalogo_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN ('servicio','producto')),
      codigo TEXT,
      descripcion TEXT,
      precio_centimos INTEGER NOT NULL CHECK (precio_centimos >= 0),
      tasa_igv_bp INTEGER NOT NULL DEFAULT 1800 CHECK (tasa_igv_bp BETWEEN 0 AND 10000),
      stock_milesimas INTEGER NOT NULL DEFAULT 0 CHECK (stock_milesimas >= 0),
      unidad_medida TEXT NOT NULL DEFAULT 'unidad',
      activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS movimientos_inventario (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      catalogo_item_id INTEGER NOT NULL REFERENCES catalogo_items(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL CHECK (tipo IN ('ingreso_inicial','entrada','salida','venta')),
      cantidad_milesimas INTEGER NOT NULL CHECK (cantidad_milesimas != 0),
      stock_resultante_milesimas INTEGER NOT NULL CHECK (stock_resultante_milesimas >= 0),
      comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE RESTRICT,
      usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      motivo TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS emisores_tributarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ruc TEXT NOT NULL CHECK (length(ruc) = 11 AND ruc NOT GLOB '*[^0-9]*'),
      razon_social TEXT NOT NULL,
      nombre_comercial TEXT,
      direccion TEXT NOT NULL,
      regimen_tributario TEXT NOT NULL,
      ambiente TEXT NOT NULL DEFAULT 'pruebas'
        CHECK (ambiente IN ('pruebas','produccion')),
      activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (ruc, ambiente)
    );

    CREATE TABLE IF NOT EXISTS series_tributarias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emisor_id INTEGER NOT NULL REFERENCES emisores_tributarios(id) ON DELETE RESTRICT,
      tipo_comprobante TEXT NOT NULL
        CHECK (tipo_comprobante IN ('boleta','factura','nota_credito','nota_debito')),
      serie TEXT NOT NULL CHECK (length(serie) BETWEEN 1 AND 10),
      siguiente_correlativo INTEGER NOT NULL DEFAULT 1 CHECK (siguiente_correlativo > 0),
      activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0,1)),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (emisor_id, tipo_comprobante, serie)
    );

    CREATE TABLE IF NOT EXISTS comprobantes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      clave_idempotencia TEXT NOT NULL UNIQUE,
      tipo_comprobante TEXT NOT NULL CHECK (tipo_comprobante IN ('boleta','factura')),
      cliente_id INTEGER REFERENCES clientes(id) ON DELETE RESTRICT,
      cliente_nombre TEXT NOT NULL,
      cliente_tipo_documento TEXT NOT NULL CHECK (cliente_tipo_documento IN ('DNI','RUC','SIN_DOCUMENTO')),
      cliente_numero_documento TEXT,
      cliente_direccion TEXT,
      cliente_nombres TEXT,
      cliente_apellido_paterno TEXT,
      cliente_apellido_materno TEXT,
      cliente_nombre_comercial TEXT,
      cliente_estado_contribuyente TEXT,
      cliente_condicion_domicilio TEXT,
      cliente_departamento TEXT,
      cliente_provincia TEXT,
      cliente_distrito TEXT,
      fecha_emision TEXT NOT NULL,
      subtotal_centimos INTEGER NOT NULL,
      descuento_centimos INTEGER NOT NULL,
      igv_centimos INTEGER NOT NULL,
      total_centimos INTEGER NOT NULL,
      estado_registro TEXT NOT NULL DEFAULT 'interno' CHECK (estado_registro = 'interno'),
      estado_sunat TEXT NOT NULL DEFAULT 'no_configurado'
        CHECK (estado_sunat IN ('no_configurado','pendiente','aceptado','rechazado','error')),
      serie TEXT,
      numero_correlativo INTEGER,
      xml_path TEXT,
      pdf_path TEXT,
      respuesta_sunat_json TEXT,
      constancia_path TEXT,
      creado_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS comprobante_detalles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comprobante_id INTEGER NOT NULL REFERENCES comprobantes(id) ON DELETE RESTRICT,
      catalogo_item_id INTEGER REFERENCES catalogo_items(id) ON DELETE SET NULL,
      concepto TEXT NOT NULL,
      tipo_item TEXT NOT NULL CHECK (tipo_item IN ('servicio','producto','manual')),
      cantidad_milesimas INTEGER NOT NULL CHECK (cantidad_milesimas > 0),
      precio_unitario_centimos INTEGER NOT NULL CHECK (precio_unitario_centimos >= 0),
      bruto_centimos INTEGER NOT NULL,
      descuento_bp INTEGER NOT NULL CHECK (descuento_bp BETWEEN 0 AND 10000),
      descuento_centimos INTEGER NOT NULL,
      igv_bp INTEGER NOT NULL CHECK (igv_bp BETWEEN 0 AND 10000),
      igv_centimos INTEGER NOT NULL,
      total_centimos INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS comprobante_eventos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comprobante_id INTEGER NOT NULL REFERENCES comprobantes(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL,
      codigo TEXT,
      mensaje TEXT NOT NULL,
      detalle_json TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sunat_archivos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comprobante_id INTEGER NOT NULL REFERENCES comprobantes(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL CHECK (tipo IN ('xml_original','xml_firmado','cdr','pdf')),
      ruta_relativa TEXT NOT NULL UNIQUE,
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      tipo_mime TEXT NOT NULL,
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sunat_resumenes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      emisor_id INTEGER NOT NULL REFERENCES emisores_tributarios(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL CHECK (tipo IN ('resumen_diario','comunicacion_baja','reversion')),
      fecha_documento TEXT NOT NULL,
      correlativo INTEGER NOT NULL CHECK (correlativo > 0),
      estado TEXT NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente','enviado','en_proceso','aceptado','rechazado','error')),
      ticket TEXT,
      xml_original_path TEXT,
      xml_firmado_path TEXT,
      zip_path TEXT,
      cdr_path TEXT,
      intentos INTEGER NOT NULL DEFAULT 0,
      siguiente_intento_en TEXT,
      ultimo_error TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (emisor_id, tipo, fecha_documento, correlativo)
    );

    CREATE TABLE IF NOT EXISTS sunat_trabajos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE CASCADE,
      resumen_id INTEGER REFERENCES sunat_resumenes(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL
        CHECK (tipo IN ('generar','send_bill','send_summary','consultar_ticket','consultar_cdr')),
      estado TEXT NOT NULL DEFAULT 'pendiente'
        CHECK (estado IN ('pendiente','en_proceso','completado','fallido','cancelado')),
      intento INTEGER NOT NULL DEFAULT 0,
      max_intentos INTEGER NOT NULL DEFAULT 8,
      siguiente_intento_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      reclamado_en TEXT,
      payload_hash TEXT,
      ultimo_error TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sunat_auditoria (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      comprobante_id INTEGER REFERENCES comprobantes(id) ON DELETE SET NULL,
      resumen_id INTEGER REFERENCES sunat_resumenes(id) ON DELETE SET NULL,
      trabajo_id INTEGER REFERENCES sunat_trabajos(id) ON DELETE SET NULL,
      direccion TEXT NOT NULL CHECK (direccion IN ('salida','entrada')),
      operacion TEXT NOT NULL,
      endpoint TEXT,
      http_estado INTEGER,
      solicitud_sha256 TEXT,
      respuesta_sha256 TEXT,
      estado_sunat TEXT,
      codigo_sunat TEXT,
      mensaje TEXT,
      detalle_json TEXT,
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE TABLE IF NOT EXISTS sunat_resumen_archivos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      resumen_id INTEGER NOT NULL REFERENCES sunat_resumenes(id) ON DELETE RESTRICT,
      tipo TEXT NOT NULL CHECK (tipo IN ('xml_original','xml_firmado','zip','cdr')),
      ruta_relativa TEXT NOT NULL UNIQUE,
      sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
      tipo_mime TEXT NOT NULL,
      bytes INTEGER NOT NULL CHECK (bytes > 0),
      creado_en TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_mascotas_cliente ON mascotas(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_citas_fecha ON citas(fecha);
    CREATE INDEX IF NOT EXISTS idx_citas_mascota ON citas(mascota_id);
    CREATE INDEX IF NOT EXISTS idx_historial_mascota ON historial_clinico(mascota_id);
    CREATE INDEX IF NOT EXISTS idx_pendientes_estado ON pendientes(estado);
    CREATE INDEX IF NOT EXISTS idx_comprobantes_fecha ON comprobantes(fecha_emision);
    CREATE INDEX IF NOT EXISTS idx_comprobantes_cliente ON comprobantes(cliente_id);
    CREATE INDEX IF NOT EXISTS idx_comprobantes_estado ON comprobantes(estado_sunat);
    CREATE INDEX IF NOT EXISTS idx_catalogo_tipo ON catalogo_items(tipo, activo);
    CREATE INDEX IF NOT EXISTS idx_movimientos_inventario_item
      ON movimientos_inventario(catalogo_item_id, creado_en DESC);
    CREATE INDEX IF NOT EXISTS idx_series_tributarias_emisor
      ON series_tributarias(emisor_id, activo, tipo_comprobante);
    CREATE INDEX IF NOT EXISTS idx_sunat_archivos_comprobante
      ON sunat_archivos(comprobante_id, tipo, creado_en);
    CREATE INDEX IF NOT EXISTS idx_sunat_trabajos_listo
      ON sunat_trabajos(estado, siguiente_intento_en, id);
    CREATE INDEX IF NOT EXISTS idx_sunat_auditoria_documento
      ON sunat_auditoria(comprobante_id, resumen_id, creado_en);
  `);

  migrateUsuariosRoles(database);
  ensureClienteDniColumn(database);
  ensureClienteDocumentColumns(database);
  ensureFiscalCustomerColumns(database);
  ensureMascotasImportantColumn(database);
  ensureCitasTipoColumn(database);
  ensureHistorialClinicoColumns(database);
  ensureSunatComprobanteColumns(database);
  ensureCatalogInventoryColumns(database);
}

function ensureCatalogInventoryColumns(database: DatabaseSync) {
  const columns = new Set(
    (database.prepare(`PRAGMA table_info(catalogo_items)`).all() as { name: string }[])
      .map((column) => column.name)
  );
  const additions: [string, string][] = [
    ["codigo", "TEXT"],
    ["stock_milesimas", "INTEGER NOT NULL DEFAULT 0"],
    ["unidad_medida", "TEXT NOT NULL DEFAULT 'unidad'"],
  ];
  for (const [name, definition] of additions) {
    if (!columns.has(name)) {
      database.exec(`ALTER TABLE catalogo_items ADD COLUMN ${name} ${definition}`);
    }
  }
  database.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_catalogo_items_codigo
      ON catalogo_items(codigo COLLATE NOCASE)
      WHERE codigo IS NOT NULL AND codigo <> '';
  `);
}

function ensureSunatComprobanteColumns(database: DatabaseSync) {
  const columns = new Set(
    (database.prepare(`PRAGMA table_info(comprobantes)`).all() as { name: string }[])
      .map((column) => column.name)
  );
  const additions: [string, string][] = [
    ["emisor_id", "INTEGER"],
    ["ticket_sunat", "TEXT"],
    ["xml_original_path", "TEXT"],
    ["xml_firmado_path", "TEXT"],
  ];
  for (const [name, type] of additions) {
    if (!columns.has(name)) {
      database.exec(`ALTER TABLE comprobantes ADD COLUMN ${name} ${type}`);
    }
  }
  database.exec(`
    CREATE INDEX IF NOT EXISTS idx_comprobantes_emisor
      ON comprobantes(emisor_id, estado_sunat);
  `);
}

function ensureFiscalCustomerColumns(database: DatabaseSync) {
  const additions: {
    table: "clientes" | "comprobantes";
    columns: readonly string[];
  }[] = [
    {
      table: "clientes",
      columns: [
        "nombres",
        "apellido_paterno",
        "apellido_materno",
        "nombre_comercial",
        "estado_contribuyente",
        "condicion_domicilio",
        "departamento",
        "provincia",
        "distrito",
      ],
    },
    {
      table: "comprobantes",
      columns: [
        "cliente_nombres",
        "cliente_apellido_paterno",
        "cliente_apellido_materno",
        "cliente_nombre_comercial",
        "cliente_estado_contribuyente",
        "cliente_condicion_domicilio",
        "cliente_departamento",
        "cliente_provincia",
        "cliente_distrito",
      ],
    },
  ];

  for (const { table, columns } of additions) {
    const existing = new Set(
      (database.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[])
        .map((column) => column.name)
    );
    for (const column of columns) {
      if (!existing.has(column)) {
        database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
      }
    }
  }
}

function ensureClienteDocumentColumns(database: DatabaseSync) {
  const cols = database.prepare(`PRAGMA table_info(clientes)`).all() as {
    name: string;
  }[];
  const names = new Set(cols.map((c) => c.name));
  if (!names.has("tipo_documento")) {
    database.exec(`ALTER TABLE clientes ADD COLUMN tipo_documento TEXT NOT NULL DEFAULT 'DNI'`);
  }
  if (!names.has("numero_documento")) {
    database.exec(`ALTER TABLE clientes ADD COLUMN numero_documento TEXT`);
  }
  database.exec(`
    UPDATE clientes
    SET tipo_documento = 'DNI', numero_documento = dni
    WHERE numero_documento IS NULL AND dni IS NOT NULL
  `);
}

function ensureCitasTipoColumn(database: DatabaseSync) {
  const cols = database.prepare(`PRAGMA table_info(citas)`).all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === "tipo")) {
    database.exec(`ALTER TABLE citas ADD COLUMN tipo TEXT NOT NULL DEFAULT 'medica'`);
  }
}

function ensureClienteDniColumn(database: DatabaseSync) {
  const cols = database.prepare(`PRAGMA table_info(clientes)`).all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === "dni")) {
    database.exec(`ALTER TABLE clientes ADD COLUMN dni TEXT`);
  }
}

function ensureMascotasImportantColumn(database: DatabaseSync) {
  const cols = database.prepare(`PRAGMA table_info(mascotas)`).all() as {
    name: string;
  }[];
  if (!cols.some((c) => c.name === "importante")) {
    database.exec(`ALTER TABLE mascotas ADD COLUMN importante TEXT`);
  }
}

function ensureHistorialClinicoColumns(database: DatabaseSync) {
  const cols = database
    .prepare(`PRAGMA table_info(historial_clinico)`)
    .all() as { name: string }[];
  const names = new Set(cols.map((c) => c.name));
  const additions: [string, string][] = [
    ["motivo_consulta", "TEXT"],
    ["anamnesis", "TEXT"],
    ["fc_lpm", "REAL"],
    ["fr_rpm", "REAL"],
    ["estado_hidratacion", "TEXT"],
    ["mucosas", "TEXT"],
    ["tllc_seg", "REAL"],
    ["condicion_corporal", "TEXT"],
    ["hallazgos", "TEXT"],
    ["examenes_complementarios", "TEXT"],
    ["evolucion_observaciones", "TEXT"],
    ["pronostico", "TEXT"],
  ];
  for (const [name, type] of additions) {
    if (!names.has(name)) {
      database.exec(`ALTER TABLE historial_clinico ADD COLUMN ${name} ${type}`);
    }
  }
}
