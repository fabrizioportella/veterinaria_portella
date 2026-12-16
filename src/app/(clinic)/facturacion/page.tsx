"use client";

import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { apiJson } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import { calculateBillingLine } from "@/lib/billing";
import type { CatalogoItem, Cliente, Comprobante } from "@/lib/types";

type DraftLine = {
  catalogo_item_id: number | null;
  concepto: string;
  tipo_item: "servicio" | "producto" | "manual";
  cantidad: number;
  precio_unitario: number;
  descuento_porcentaje: number;
  igv_bp: number;
};

type LookupResult = {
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

const emptyFiscalData = {
  nombres: "",
  apellido_paterno: "",
  apellido_materno: "",
  nombre_comercial: "",
  estado_contribuyente: "",
  condicion_domicilio: "",
  departamento: "",
  provincia: "",
  distrito: "",
};

const today = new Date().toLocaleDateString("en-CA");
const emptyCatalog = {
  id: 0,
  nombre: "",
  tipo: "servicio" as "servicio" | "producto",
  descripcion: "",
  precio: "",
};

function money(cents: number) {
  return (cents / 100).toLocaleString("es-PE", {
    style: "currency",
    currency: "PEN",
  });
}

function lineAmount(line: DraftLine) {
  const calculated = calculateBillingLine(line);
  return {
    gross: calculated.bruto_centimos,
    discount: calculated.descuento_centimos,
    tax: calculated.igv_centimos,
    total: calculated.total_centimos,
  };
}

export default function FacturacionPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<CatalogoItem[]>([]);
  const [clients, setClients] = useState<Cliente[]>([]);
  const [receipts, setReceipts] = useState<Comprobante[]>([]);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerDocumentType, setCustomerDocumentType] = useState<"DNI" | "RUC" | "SIN_DOCUMENTO">("SIN_DOCUMENTO");
  const [customerDocument, setCustomerDocument] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerFiscal, setCustomerFiscal] = useState(emptyFiscalData);
  const [documentType, setDocumentType] = useState<"boleta" | "factura">("boleta");
  const [emissionDate, setEmissionDate] = useState(today);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [catalogSelection, setCatalogSelection] = useState("");
  const [barcode, setBarcode] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualPrice, setManualPrice] = useState("");
  const [igvRate, setIgvRate] = useState("18");
  const [quantity, setQuantity] = useState("1");
  const [discount, setDiscount] = useState("0");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [lookupBusy, setLookupBusy] = useState(false);
  const [selectedReceipt, setSelectedReceipt] = useState<Comprobante | null>(null);
  const [catalogForm, setCatalogForm] = useState(emptyCatalog);
  const [catalogError, setCatalogError] = useState("");
  const [filters, setFilters] = useState({ from: "", to: "", tipo: "", estado: "", q: "" });
  const idempotencyKey = useRef("");
  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const totals = useMemo(
    () =>
      lines.reduce(
        (sum, line) => {
          const amount = lineAmount(line);
          sum.subtotal += amount.gross;
          sum.discount += amount.discount;
          sum.tax += amount.tax;
          sum.total += amount.total;
          return sum;
        },
        { subtotal: 0, discount: 0, tax: 0, total: 0 }
      ),
    [lines]
  );

  async function loadCatalogAndClients() {
    const [catalog, customers] = await Promise.all([
      apiJson<CatalogoItem[]>("/api/facturacion/catalogo"),
      apiJson<Cliente[]>("/api/clientes"),
    ]);
    setItems(catalog);
    setClients(customers);
  }

  async function loadReceipts() {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    setReceipts(await apiJson<Comprobante[]>(`/api/facturacion?${params}`));
  }

  useEffect(() => {
    loadCatalogAndClients().catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    loadReceipts().catch((e) => setError(e.message));
  }, [filters]);

  function selectClient(value: string) {
    setSelectedClientId(value);
    const client = clients.find((entry) => entry.id === Number(value));
    if (client) {
      setCustomerName(client.nombre);
      setCustomerDocumentType(client.tipo_documento || (client.dni ? "DNI" : "SIN_DOCUMENTO"));
      setCustomerDocument(client.numero_documento || client.dni || "");
      setCustomerAddress(client.direccion || "");
      setCustomerFiscal({
        nombres: client.nombres || "",
        apellido_paterno: client.apellido_paterno || "",
        apellido_materno: client.apellido_materno || "",
        nombre_comercial: client.nombre_comercial || "",
        estado_contribuyente: client.estado_contribuyente || "",
        condicion_domicilio: client.condicion_domicilio || "",
        departamento: client.departamento || "",
        provincia: client.provincia || "",
        distrito: client.distrito || "",
      });
    } else {
      setCustomerName("");
      setCustomerDocumentType("SIN_DOCUMENTO");
      setCustomerDocument("");
      setCustomerAddress("");
      setCustomerFiscal(emptyFiscalData);
    }
  }

  async function lookupDocument() {
    setError("");
    setNotice("");
    setLookupBusy(true);
    try {
      const result = await apiJson<LookupResult>(
        `/api/clientes/consulta-documento?tipo=${customerDocumentType}&numero=${encodeURIComponent(customerDocument)}`
      );
      setSelectedClientId("");
      setCustomerName(result.nombre);
      setCustomerAddress(result.direccion || "");
      setCustomerFiscal({
        nombres: result.nombres || "",
        apellido_paterno: result.apellido_paterno || "",
        apellido_materno: result.apellido_materno || "",
        nombre_comercial: result.nombre_comercial || "",
        estado_contribuyente: result.estado_contribuyente || "",
        condicion_domicilio: result.condicion_domicilio || "",
        departamento: result.departamento || "",
        provincia: result.provincia || "",
        distrito: result.distrito || "",
      });
      setNotice("Datos consultados; verifica y corrige la información antes de registrar.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo consultar el documento. Puedes completar los datos manualmente.");
    } finally {
      setLookupBusy(false);
    }
  }

  function addCatalogLine() {
    const item = items.find((entry) => entry.id === Number(catalogSelection) && entry.activo);
    if (!item) {
      setError("Selecciona un servicio o producto del catálogo.");
      return;
    }
    const line: DraftLine = {
      catalogo_item_id: item.id,
      concepto: item.nombre,
      tipo_item: item.tipo,
      cantidad: Number(quantity),
      precio_unitario: item.precio_centimos / 100,
      descuento_porcentaje: Number(discount),
      igv_bp: Math.round(Number(igvRate) * 100),
    };
    try {
      lineAmount(line);
      setError("");
      setLines((current) => [...current, line]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Revisa cantidad y descuento.");
    }
  }

  function addScannedItem(rawCode: string) {
    const code = rawCode.trim().toLocaleUpperCase();
    const item = items.find(
      (entry) =>
        entry.activo &&
        entry.codigo?.trim().toLocaleUpperCase() === code
    );
    if (!item) {
      setError(`No se encontró un producto activo con el código "${rawCode.trim()}".`);
      return;
    }

    const taxRate = Math.round(Number(igvRate) * 100);
    const discountRate = Number(discount);
    const itemLines = lines.filter((line) => line.catalogo_item_id === item.id);
    const quantityInSale = itemLines.reduce(
      (total, line) => total + Math.round(line.cantidad * 1000),
      0
    );
    if (
      item.tipo === "producto" &&
      quantityInSale + 1000 > item.stock_milesimas
    ) {
      setError(
        `Stock insuficiente para ${item.nombre}. Disponible: ${(item.stock_milesimas / 1000).toFixed(3)} ${item.unidad_medida}.`
      );
      return;
    }

    const matchingLineIndex = lines.findIndex(
      (line) =>
        line.catalogo_item_id === item.id &&
        line.igv_bp === taxRate &&
        line.descuento_porcentaje === discountRate
    );
    const existingLine = matchingLineIndex >= 0 ? lines[matchingLineIndex] : null;
    const nextLine: DraftLine = existingLine
      ? { ...existingLine, cantidad: existingLine.cantidad + 1 }
      : {
          catalogo_item_id: item.id,
          concepto: item.nombre,
          tipo_item: item.tipo,
          cantidad: 1,
          precio_unitario: item.precio_centimos / 100,
          descuento_porcentaje: discountRate,
          igv_bp: taxRate,
        };

    try {
      lineAmount(nextLine);
      setLines((current) =>
        existingLine
          ? current.map((line, index) =>
              index === matchingLineIndex ? nextLine : line
            )
          : [...current, nextLine]
      );
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo agregar el producto escaneado.");
    }
  }

  function addManualLine() {
    if (!manualName.trim()) {
      setError("Escribe el nombre del concepto manual.");
      return;
    }
    const line: DraftLine = {
      catalogo_item_id: null,
      concepto: manualName.trim(),
      tipo_item: "manual",
      cantidad: Number(quantity),
      precio_unitario: Number(manualPrice),
      descuento_porcentaje: Number(discount),
      igv_bp: Math.round(Number(igvRate) * 100),
    };
    try {
      lineAmount(line);
      setError("");
      setLines((current) => [...current, line]);
      setManualName("");
      setManualPrice("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Revisa el precio, la cantidad y el IGV.");
    }
  }

  async function submitSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    if (!selectedClientId && !customerName.trim()) {
      setError("Selecciona un cliente existente o completa sus datos.");
      return;
    }
    if (!lines.length) {
      setError("Agrega al menos un concepto a la venta.");
      return;
    }
    if (!idempotencyKey.current) {
      idempotencyKey.current = crypto.randomUUID();
    }
    const payload = {
      clave_idempotencia: idempotencyKey.current,
      tipo_comprobante: documentType,
      cliente_id: selectedClientId ? Number(selectedClientId) : undefined,
      cliente_nombre: customerName.trim(),
      cliente_tipo_documento: customerDocumentType,
      cliente_numero_documento: customerDocument,
      cliente_direccion: customerAddress,
      cliente_nombres: customerFiscal.nombres,
      cliente_apellido_paterno: customerFiscal.apellido_paterno,
      cliente_apellido_materno: customerFiscal.apellido_materno,
      cliente_nombre_comercial: customerFiscal.nombre_comercial,
      cliente_estado_contribuyente: customerFiscal.estado_contribuyente,
      cliente_condicion_domicilio: customerFiscal.condicion_domicilio,
      cliente_departamento: customerFiscal.departamento,
      cliente_provincia: customerFiscal.provincia,
      cliente_distrito: customerFiscal.distrito,
      fecha_emision: emissionDate,
      detalles: lines,
    };
    try {
      const response = await apiJson<{ id: number; duplicate: boolean }>(
        "/api/facturacion",
        { method: "POST", body: JSON.stringify(payload) }
      );
      idempotencyKey.current = "";
      setNotice(
        `Venta interna ${String(response.id).padStart(6, "0")} registrada. No es una boleta/factura electrónica ni fue enviada a SUNAT.`
      );
      setLines([]);
      setSelectedReceipt(await apiJson<Comprobante>(`/api/facturacion/${response.id}`));
      await loadCatalogAndClients();
      await loadReceipts();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar la venta.");
    }
  }

  async function saveCatalog(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCatalogError("");
    const payload = {
      id: catalogForm.id || undefined,
      nombre: catalogForm.nombre,
      tipo: catalogForm.tipo,
      descripcion: catalogForm.descripcion,
      precio: Number(catalogForm.precio),
    };
    try {
      await apiJson("/api/facturacion/catalogo", {
        method: catalogForm.id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      setCatalogForm(emptyCatalog);
      await loadCatalogAndClients();
    } catch (e) {
      setCatalogError(e instanceof Error ? e.message : "No se pudo guardar el concepto.");
    }
  }

  async function archiveItem(id: number) {
    if (!confirm("¿Desactivar este concepto del catálogo?")) return;
    setError("");
    try {
      await apiJson(`/api/facturacion/catalogo?id=${id}`, { method: "DELETE" });
      await loadCatalogAndClients();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo desactivar el concepto.");
    }
  }

  async function openReceipt(id: number) {
    try {
      setSelectedReceipt(await apiJson<Comprobante>(`/api/facturacion/${id}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar el documento.");
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Facturación</h2>
          <p>Registro interno de ventas y conceptos de servicios y productos</p>
        </div>
      </div>

      <div className="notice" style={{ border: "1px solid var(--warn)", padding: "1rem", borderRadius: 10, marginBottom: "1rem" }}>
        <strong>Emisión electrónica SUNAT pendiente de configuración.</strong>
        <div>Los comprobantes que registres aquí son documentos internos: no tienen validez tributaria ni se envían a SUNAT.</div>
      </div>
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      {notice ? <p style={{ color: "var(--ok)" }}>{notice}</p> : null}

      <section className="panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
        <h3>Registrar venta interna</h3>
        <form onSubmit={submitSale}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="tipo-comprobante">Tipo de documento interno</label>
              <select id="tipo-comprobante" value={documentType} onChange={(e) => setDocumentType(e.target.value as "boleta" | "factura")}>
                <option value="boleta">Boleta (interna)</option>
                <option value="factura">Factura (interna; requiere RUC)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="fecha-emision">Fecha de registro</label>
              <input id="fecha-emision" type="date" required value={emissionDate} onChange={(e) => setEmissionDate(e.target.value)} />
            </div>
            <div className="field full">
              <label htmlFor="cliente-existente">Cliente existente</label>
              <select id="cliente-existente" value={selectedClientId} onChange={(e) => selectClient(e.target.value)}>
                <option value="">Seleccionar o ingresar datos manualmente</option>
                {clients.map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.nombre} · {client.tipo_documento || "DNI"} {client.numero_documento || client.dni || ""}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cliente-tipo-documento">Documento del cliente</label>
              <select
                id="cliente-tipo-documento"
                value={customerDocumentType}
                onChange={(e) => {
                  setSelectedClientId("");
                  setCustomerDocumentType(e.target.value as "DNI" | "RUC" | "SIN_DOCUMENTO");
                }}
              >
                <option value="SIN_DOCUMENTO">Sin documento</option>
                <option value="DNI">DNI</option>
                <option value="RUC">RUC</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="cliente-numero-documento">Número de documento</label>
              <input id="cliente-numero-documento" inputMode="numeric" maxLength={11} value={customerDocument} onChange={(e) => { setSelectedClientId(""); setCustomerDocument(e.target.value.replace(/\D/g, "")); }} />
            </div>
            <div className="field full">
              <button type="button" className="btn secondary" disabled={lookupBusy || customerDocumentType === "SIN_DOCUMENTO"} onClick={lookupDocument}>
                {lookupBusy ? "Consultando…" : "Consultar DNI/RUC"}
              </button>
              <small>La consulta requiere una fuente configurada en el servidor; si no está disponible, completa los datos manualmente.</small>
            </div>
            <div className="field">
              <label htmlFor="cliente-nombre">Nombre o razón social</label>
              <input id="cliente-nombre" required maxLength={120} value={customerName} onChange={(e) => { setCustomerName(e.target.value); setSelectedClientId(""); }} />
            </div>
            <div className="field">
              <label htmlFor="cliente-direccion">Dirección</label>
              <input id="cliente-direccion" maxLength={250} value={customerAddress} onChange={(e) => { setSelectedClientId(""); setCustomerAddress(e.target.value); }} />
            </div>
            <details className="field full">
              <summary>Datos fiscales complementarios</summary>
              <div className="form-grid" style={{ marginTop: ".75rem" }}>
                <div className="field">
                  <label htmlFor="cliente-nombres">Nombres</label>
                  <input id="cliente-nombres" maxLength={120} value={customerFiscal.nombres} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, nombres: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-apellido-paterno">Apellido paterno</label>
                  <input id="cliente-apellido-paterno" maxLength={120} value={customerFiscal.apellido_paterno} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, apellido_paterno: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-apellido-materno">Apellido materno</label>
                  <input id="cliente-apellido-materno" maxLength={120} value={customerFiscal.apellido_materno} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, apellido_materno: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-nombre-comercial">Nombre comercial</label>
                  <input id="cliente-nombre-comercial" maxLength={160} value={customerFiscal.nombre_comercial} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, nombre_comercial: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-estado">Estado del contribuyente</label>
                  <input id="cliente-estado" maxLength={80} value={customerFiscal.estado_contribuyente} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, estado_contribuyente: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-condicion">Condición del domicilio fiscal</label>
                  <input id="cliente-condicion" maxLength={80} value={customerFiscal.condicion_domicilio} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, condicion_domicilio: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-departamento">Departamento</label>
                  <input id="cliente-departamento" maxLength={100} value={customerFiscal.departamento} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, departamento: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-provincia">Provincia</label>
                  <input id="cliente-provincia" maxLength={100} value={customerFiscal.provincia} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, provincia: e.target.value })); }} />
                </div>
                <div className="field">
                  <label htmlFor="cliente-distrito">Distrito</label>
                  <input id="cliente-distrito" maxLength={100} value={customerFiscal.distrito} onChange={(e) => { setSelectedClientId(""); setCustomerFiscal((current) => ({ ...current, distrito: e.target.value })); }} />
                </div>
              </div>
            </details>
          </div>

          <h4>Conceptos</h4>
          <div className="form-grid">
            <div className="field full">
              <label htmlFor="barcode">Escanear código de barras</label>
              <input
                ref={barcodeInputRef}
                id="barcode"
                autoComplete="off"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return;
                  e.preventDefault();
                  const scannedCode = e.currentTarget.value.trim();
                  setBarcode("");
                  if (scannedCode) {
                    addScannedItem(scannedCode);
                    barcodeInputRef.current?.focus();
                  }
                }}
                placeholder="Escanea el código y presiona Enter"
              />
              <small>El producto se agrega con cantidad 1; vuelve a escanear para aumentarla.</small>
            </div>
            <div className="field full">
              <label htmlFor="catalogo-item">Servicio o producto</label>
              <select id="catalogo-item" value={catalogSelection} onChange={(e) => setCatalogSelection(e.target.value)}>
                <option value="">Seleccionar del catálogo</option>
                {items.filter((item) => item.activo).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.tipo === "servicio" ? "Servicio" : "Bien"} ·{" "}
                    {item.codigo ? `${item.codigo} · ` : ""}
                    {item.nombre} · {item.unidad_medida}
                    {item.tipo === "producto"
                      ? ` · Stock: ${(item.stock_milesimas / 1000).toLocaleString("es-PE", { maximumFractionDigits: 3 })}`
                      : ""}{" "}
                    · {money(item.precio_centimos)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="quantity">Cantidad</label>
              <input id="quantity" type="number" min="0.001" step="0.001" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="discount">Descuento (%)</label>
              <input id="discount" type="number" min="0" max="100" step="0.01" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="igv-rate">IGV (%)</label>
              <input id="igv-rate" type="number" min="0" max="100" step="0.01" value={igvRate} onChange={(e) => setIgvRate(e.target.value)} />
              <small>Se aplica al concepto que agregues a esta venta.</small>
            </div>
          </div>
          <div className="actions" style={{ marginTop: ".75rem" }}>
            <button type="button" className="btn secondary" onClick={addCatalogLine}>Agregar del catálogo</button>
          </div>

          <details style={{ marginTop: "1rem" }}>
            <summary>Agregar concepto manual</summary>
            <div className="form-grid" style={{ marginTop: ".75rem" }}>
              <div className="field">
                <label htmlFor="manual-name">Descripción</label>
                <input id="manual-name" maxLength={200} value={manualName} onChange={(e) => setManualName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="manual-price">Valor unitario (S/)</label>
                <input id="manual-price" type="number" min="0" max="1000000" step="0.01" value={manualPrice} onChange={(e) => setManualPrice(e.target.value)} />
              </div>
              <div className="field">
                <button type="button" className="btn secondary" style={{ marginTop: "1.4rem" }} onClick={addManualLine}>Agregar manual</button>
              </div>
            </div>
          </details>

          {lines.length ? (
            <div className="table-wrap" style={{ marginTop: "1rem" }}>
              <table>
                <thead><tr><th>Concepto</th><th>Cantidad</th><th>Precio</th><th>Descuento</th><th>IGV</th><th>Total</th><th></th></tr></thead>
                <tbody>
                  {lines.map((line, index) => {
                    const amount = lineAmount(line);
                    return (
                      <tr key={`${line.concepto}-${index}`}>
                        <td>{line.concepto}</td>
                        <td>{line.cantidad}</td>
                        <td>{money(Math.round(line.precio_unitario * 100))}</td>
                        <td>{money(amount.discount)}</td>
                        <td>{money(amount.tax)}</td>
                        <td>{money(amount.total)}</td>
                        <td><button type="button" className="btn danger small" onClick={() => setLines((current) => current.filter((_, i) => i !== index))}>Quitar</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <p className="empty">Agrega servicios o productos para ver el detalle.</p>}

          <div style={{ maxWidth: 360, margin: "1rem 0 1rem auto" }}>
            <div className="summary-row"><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>
            <div className="summary-row"><span>Descuentos</span><strong>{money(totals.discount)}</strong></div>
            <div className="summary-row"><span>Impuestos (IGV)</span><strong>{money(totals.tax)}</strong></div>
            <div className="summary-row" style={{ borderTop: "1px solid var(--line)", paddingTop: ".6rem" }}><span>Total</span><strong>{money(totals.total)}</strong></div>
          </div>
          <button type="submit" className="btn" disabled={!lines.length}>Registrar venta interna</button>
        </form>
      </section>

      {selectedReceipt ? (
        <section className="panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
          <div className="page-header">
            <div>
              <h3>{selectedReceipt.tipo_comprobante === "boleta" ? "Boleta interna" : "Factura interna"} INT-{String(selectedReceipt.id).padStart(6, "0")}</h3>
              <p>{selectedReceipt.cliente_nombre} · {selectedReceipt.fecha_emision} · No enviada a SUNAT</p>
            </div>
            <button type="button" className="btn secondary" onClick={() => setSelectedReceipt(null)}>Cerrar detalle</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Concepto</th><th>Cantidad</th><th>Precio unitario</th><th>IGV</th><th>Total</th></tr></thead>
              <tbody>{selectedReceipt.detalles?.map((line) => (
                <tr key={line.id}>
                  <td>{line.concepto}</td>
                  <td>{line.cantidad_milesimas / 1000}</td>
                  <td>{money(line.precio_unitario_centimos)}</td>
                  <td>{money(line.igv_centimos)}</td>
                  <td>{money(line.total_centimos)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          <p><strong>Total:</strong> {money(selectedReceipt.total_centimos)}</p>
          <div className="actions">
            <a className="btn secondary" target="_blank" rel="noreferrer" href={`/api/facturacion/${selectedReceipt.id}/documento`}>Vista para imprimir / guardar PDF</a>
            <a className="btn secondary" href={`/api/facturacion/${selectedReceipt.id}/documento?descargar=1`}>Descargar documento HTML</a>
          </div>
        </section>
      ) : null}

      <section className="panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
        <h3>Historial de comprobantes internos</h3>
        <div className="toolbar" style={{ flexWrap: "wrap" }}>
          <input aria-label="Desde" type="date" value={filters.from} onChange={(e) => setFilters((current) => ({ ...current, from: e.target.value }))} />
          <input aria-label="Hasta" type="date" value={filters.to} onChange={(e) => setFilters((current) => ({ ...current, to: e.target.value }))} />
          <select aria-label="Tipo" value={filters.tipo} onChange={(e) => setFilters((current) => ({ ...current, tipo: e.target.value }))}>
            <option value="">Todos los tipos</option><option value="boleta">Boleta interna</option><option value="factura">Factura interna</option>
          </select>
          <select aria-label="Estado SUNAT" value={filters.estado} onChange={(e) => setFilters((current) => ({ ...current, estado: e.target.value }))}>
            <option value="">Todos los estados</option><option value="no_configurado">No configurado</option>
          </select>
          <input className="search" aria-label="Buscar comprobantes" placeholder="Cliente, documento o número interno" value={filters.q} onChange={(e) => setFilters((current) => ({ ...current, q: e.target.value }))} />
        </div>
        <div className="table-wrap">
          {receipts.length ? (
            <table>
              <thead><tr><th>Número interno</th><th>Fecha</th><th>Tipo</th><th>Cliente</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>{receipts.map((receipt) => (
                <tr key={receipt.id}>
                  <td>INT-{String(receipt.id).padStart(6, "0")}</td>
                  <td>{receipt.fecha_emision}</td>
                  <td>{receipt.tipo_comprobante === "boleta" ? "Boleta interna" : "Factura interna"}</td>
                  <td>{receipt.cliente_nombre}</td>
                  <td>{money(receipt.total_centimos)}</td>
                  <td>No enviado a SUNAT</td>
                  <td><button type="button" className="btn secondary small" onClick={() => openReceipt(receipt.id)}>Consultar</button></td>
                </tr>
              ))}</tbody>
            </table>
          ) : <div className="empty">No hay registros para esos filtros.</div>}
        </div>
      </section>

      <section className="panel" style={{ padding: "1rem" }}>
        <h3>Catálogo de servicios y productos</h3>
        {user?.rol === "admin" ? (
          <form onSubmit={saveCatalog}>
            <div className="form-grid">
              <div className="field"><label>Nombre</label><input required maxLength={120} value={catalogForm.nombre} onChange={(e) => setCatalogForm((v) => ({ ...v, nombre: e.target.value }))} /></div>
              <div className="field"><label>Tipo</label><select value={catalogForm.tipo} onChange={(e) => setCatalogForm((v) => ({ ...v, tipo: e.target.value as "servicio" | "producto" }))}><option value="servicio">Servicio</option><option value="producto">Producto</option></select></div>
              <div className="field"><label>Valor unitario (S/)</label><input type="number" min="0" max="1000000" step="0.01" required value={catalogForm.precio} onChange={(e) => setCatalogForm((v) => ({ ...v, precio: e.target.value }))} /></div>
              <div className="field full"><label>Descripción (opcional)</label><input maxLength={500} value={catalogForm.descripcion} onChange={(e) => setCatalogForm((v) => ({ ...v, descripcion: e.target.value }))} /></div>
            </div>
            {catalogError ? <p style={{ color: "var(--danger)" }}>{catalogError}</p> : null}
            <div className="actions">
              <button className="btn" type="submit">{catalogForm.id ? "Guardar cambios" : "Agregar al catálogo"}</button>
              {catalogForm.id ? <button className="btn secondary" type="button" onClick={() => setCatalogForm(emptyCatalog)}>Cancelar</button> : null}
            </div>
          </form>
        ) : <p>El catálogo puede ser administrado por el administrador del sistema.</p>}
        <div className="table-wrap" style={{ marginTop: "1rem" }}>
          <table>
            <thead><tr><th>Tipo</th><th>Nombre</th><th>Valor unitario</th><th>Estado</th>{user?.rol === "admin" ? <th>Acciones</th> : null}</tr></thead>
            <tbody>{items.map((item) => (
              <tr key={item.id}>
                <td>{item.tipo}</td><td>{item.nombre}</td><td>{money(item.precio_centimos)}</td><td>{item.activo ? "Activo" : "Inactivo"}</td>
                {user?.rol === "admin" ? <td><div className="actions"><button type="button" className="btn secondary small" onClick={() => setCatalogForm({ id: item.id, nombre: item.nombre, tipo: item.tipo, descripcion: item.descripcion || "", precio: (item.precio_centimos / 100).toFixed(2) })}>Editar</button>{item.activo ? <button type="button" className="btn danger small" onClick={() => archiveItem(item.id)}>Desactivar</button> : null}</div></td> : null}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>
    </>
  );
}
