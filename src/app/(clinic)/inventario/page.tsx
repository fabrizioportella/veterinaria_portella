"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { apiJson, Modal } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import type { CatalogoItem, MovimientoInventario } from "@/lib/types";

type InventoryData = {
  items: CatalogoItem[];
  movements: MovimientoInventario[];
};

type CatalogType = "bien" | "servicio";
type ProductForm = {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string;
  tipo: CatalogType;
  unidad_medida: string;
  unidad_otro: string;
  precio: string;
  stock: string;
};

const OTHER_UNIT = "__otro__";
const measurementUnits = [
  "unidad",
  "balde",
  "botellas",
  "baldes",
  "caja",
  "frasco",
  "bolsa",
  "paquete",
  "tableta",
  "cápsula",
  "dosis",
  "ml",
  "litro",
  "gramo",
  "kg",
  "rollo",
  "par",
  "servicio",
  "hora",
  "sesión",
];

const emptyProduct: ProductForm = {
  id: 0,
  codigo: "",
  nombre: "",
  descripcion: "",
  tipo: "bien",
  unidad_medida: "unidad",
  unidad_otro: "",
  precio: "",
  stock: "0",
};

function formatStock(millesimas: number) {
  return (millesimas / 1000).toLocaleString("es-PE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function formatMoney(centimos: number) {
  return (centimos / 100).toLocaleString("es-PE", {
    style: "currency",
    currency: "PEN",
  });
}

const movementLabels: Record<MovimientoInventario["tipo"], string> = {
  ingreso_inicial: "Stock inicial",
  entrada: "Ingreso",
  salida: "Salida",
  venta: "Venta",
};

export default function InventarioPage() {
  const { user, loading } = useAuth();
  const [items, setItems] = useState<CatalogoItem[]>([]);
  const [movements, setMovements] = useState<MovimientoInventario[]>([]);
  const [productForm, setProductForm] = useState(emptyProduct);
  const [productDialogOpen, setProductDialogOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<CatalogoItem | null>(null);
  const [movementType, setMovementType] = useState<"entrada" | "salida">("entrada");
  const [movementQuantity, setMovementQuantity] = useState("");
  const [movementReason, setMovementReason] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const isAdmin = user?.rol === "admin";
  const activeGoods = items.filter((item) => item.activo && item.tipo === "producto");
  const activeServices = items.filter((item) => item.activo && item.tipo === "servicio");
  const filteredItems = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    return items.filter((item) =>
      !query ||
      item.nombre.toLocaleLowerCase().includes(query) ||
      (item.codigo || "").toLocaleLowerCase().includes(query)
    );
  }, [items, search]);

  async function loadInventory() {
    const data = await apiJson<InventoryData>("/api/inventario");
    setItems(data.items);
    setMovements(data.movements);
  }

  useEffect(() => {
    loadInventory().catch((e) => setError(e.message));
  }, []);

  function addProduct() {
    setProductForm(emptyProduct);
    setError("");
    setProductDialogOpen(true);
  }

  function editProduct(item: CatalogoItem) {
    const customUnit = !measurementUnits.includes(item.unidad_medida);
    setProductForm({
      id: item.id,
      codigo: item.codigo || "",
      nombre: item.nombre,
      descripcion: item.descripcion || "",
      tipo: item.tipo === "producto" ? "bien" : "servicio",
      unidad_medida: customUnit ? OTHER_UNIT : item.unidad_medida,
      unidad_otro: customUnit ? item.unidad_medida : "",
      precio: (item.precio_centimos / 100).toFixed(2),
      stock: "0",
    });
    setError("");
    setNotice("");
    setProductDialogOpen(true);
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const unit =
      productForm.unidad_medida === OTHER_UNIT
        ? productForm.unidad_otro.trim()
        : productForm.unidad_medida;
    try {
      await apiJson("/api/facturacion/catalogo", {
        method: productForm.id ? "PUT" : "POST",
        body: JSON.stringify({
          id: productForm.id || undefined,
          codigo: productForm.codigo,
          nombre: productForm.nombre,
          tipo: productForm.tipo === "bien" ? "producto" : "servicio",
          descripcion: productForm.descripcion,
          unidad_medida: unit,
          precio: Number(productForm.precio),
          ...(!productForm.id && productForm.tipo === "bien"
            ? { stock: Number(productForm.stock) }
            : {}),
        }),
      });
      setProductDialogOpen(false);
      setProductForm(emptyProduct);
      setNotice(productForm.id ? "Producto actualizado." : "Registro agregado al catálogo.");
      await loadInventory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el registro.");
    }
  }

  async function archiveProduct(item: CatalogoItem) {
    if (!confirm(`¿Desactivar "${item.nombre}" del catálogo de ventas?`)) return;
    setError("");
    setNotice("");
    try {
      await apiJson(`/api/facturacion/catalogo?id=${item.id}`, { method: "DELETE" });
      setNotice("Registro desactivado; sus movimientos e historial se conservaron.");
      await loadInventory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo desactivar el registro.");
    }
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedProduct) return;
    setError("");
    setNotice("");
    try {
      await apiJson("/api/inventario", {
        method: "POST",
        body: JSON.stringify({
          catalogo_item_id: selectedProduct.id,
          tipo: movementType,
          cantidad: Number(movementQuantity),
          motivo: movementReason,
        }),
      });
      setNotice(`Stock de "${selectedProduct.nombre}" actualizado.`);
      setSelectedProduct(null);
      setMovementQuantity("");
      setMovementReason("");
      await loadInventory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo ajustar el stock.");
    }
  }

  if (loading) return <p>Cargando inventario…</p>;

  return (
    <div className="inventory-page">
      <div className="page-header inventory-page-header">
        <div>
          <span className="inventory-eyebrow">Control de existencias</span>
          <h2>Inventario</h2>
          <p>Catálogo de bienes y servicios, existencias y movimientos</p>
        </div>
      </div>

      <section className="panel inventory-catalog-panel">
        <div className="toolbar inventory-toolbar">
          <div>
            <h3>Productos y servicios</h3>
            <p>{filteredItems.length} registro{filteredItems.length === 1 ? "" : "s"} en el catálogo</p>
          </div>
          <div className="actions inventory-toolbar-controls">
            <input
              className="search inventory-search"
              aria-label="Buscar por código o descripción"
              placeholder="Buscar por código o descripción"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {isAdmin ? (
              <button type="button" className="btn inventory-add-button" onClick={addProduct}>
                Agregar nuevo producto
              </button>
            ) : null}
          </div>
        </div>
        <div className="table-wrap">
          {filteredItems.length ? (
            <table className="inventory-product-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Descripción</th>
                  <th>Tipo</th>
                  <th>Unidad</th>
                  <th>Valor unitario</th>
                  <th>Existencia</th>
                  <th>Estado</th>
                  {isAdmin ? <th>Acciones</th> : null}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.id}>
                    <td data-label="Código">{item.codigo || "Sin código"}</td>
                    <td data-label="Descripción">
                      {item.nombre}
                      {item.descripcion ? (
                        <small style={{ display: "block", color: "var(--muted)" }}>
                          {item.descripcion}
                        </small>
                      ) : null}
                    </td>
                    <td data-label="Tipo">{item.tipo === "producto" ? "Bien" : "Servicio"}</td>
                    <td data-label="Unidad">{item.unidad_medida}</td>
                    <td data-label="Valor unitario">{formatMoney(item.precio_centimos)}</td>
                    <td data-label="Existencia">{item.tipo === "producto" ? `${formatStock(item.stock_milesimas)} ${item.unidad_medida}` : "—"}</td>
                    <td data-label="Estado">
                      <span className={`badge ${item.activo ? "completada" : "cancelada"}`}>
                        {item.activo ? "Activo" : "Inactivo"}
                      </span>
                    </td>
                    {isAdmin ? (
                      <td data-label="Acciones">
                        <div className="actions inventory-actions">
                          {item.activo ? (
                            <>
                              {item.tipo === "producto" ? (
                                <button
                                  type="button"
                                  className="btn secondary small"
                                  onClick={() => {
                                    setSelectedProduct(item);
                                    setError("");
                                    setMovementType("entrada");
                                  }}
                                >
                                  Ajustar stock
                                </button>
                              ) : null}
                              <button
                                type="button"
                                className="btn secondary small"
                                onClick={() => editProduct(item)}
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                className="btn danger small"
                                onClick={() => archiveProduct(item)}
                              >
                                Desactivar
                              </button>
                            </>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="empty">No hay productos o servicios que coincidan con la búsqueda.</p>}
        </div>
      </section>

      {error ? <p role="alert" className="inventory-message inventory-error">{error}</p> : null}
      {notice ? <p role="status" className="inventory-message inventory-success">{notice}</p> : null}

      <div className="stats inventory-stats">
        <div className="stat inventory-stat"><span>Bienes activos</span><strong>{activeGoods.length}</strong></div>
        <div className="stat inventory-stat"><span>Servicios activos</span><strong>{activeServices.length}</strong></div>
        <div className="stat inventory-stat"><span>Bienes sin stock</span><strong>{activeGoods.filter((item) => item.stock_milesimas === 0).length}</strong></div>
      </div>

      <p className="inventory-note">
        Las ventas descuentan el stock y no permiten superar la existencia disponible.
        {isAdmin
          ? " Los bienes que ya estaban en el catálogo comienzan con stock 0; registra su existencia antes de venderlos."
          : ""}
      </p>

      <section className="panel inventory-movements-panel">
        <details className="inventory-movements-details">
          <summary>
            <span>Movimientos recientes</span>
            <small>{movements.length} movimiento{movements.length === 1 ? "" : "s"} · últimos registros</small>
          </summary>
          <div className="table-wrap">
            {movements.length ? (
              <table className="inventory-movement-table">
                <thead><tr><th>Fecha</th><th>Producto</th><th>Movimiento</th><th>Cantidad</th><th>Stock final</th><th>Motivo</th><th>Registrado por</th></tr></thead>
                <tbody>
                  {movements.map((movement) => (
                    <tr key={movement.id}>
                      <td>{movement.creado_en}</td>
                      <td>{movement.producto_nombre}</td>
                      <td>{movementLabels[movement.tipo]}</td>
                      <td>{movement.cantidad_milesimas > 0 ? "+" : ""}{formatStock(movement.cantidad_milesimas)} {movement.unidad_medida}</td>
                      <td>{formatStock(movement.stock_resultante_milesimas)} {movement.unidad_medida}</td>
                      <td>{movement.motivo}</td>
                      <td>{movement.usuario_nombre || "Sistema"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="empty">Aún no hay movimientos de inventario.</p>}
          </div>
        </details>
      </section>

      <Modal
        open={productDialogOpen}
        title={productForm.id ? "Editar producto o servicio" : "Agregar nuevo producto"}
        onClose={() => setProductDialogOpen(false)}
      >
        <form className="inventory-form" onSubmit={saveProduct}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="producto-codigo">Código de producto</label>
              <input
                id="producto-codigo"
                value={productForm.codigo}
                onChange={(e) => setProductForm((current) => ({ ...current, codigo: e.target.value }))}
                maxLength={50}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="producto-tipo">Tipo</label>
              <select
                id="producto-tipo"
                value={productForm.tipo}
                onChange={(e) => setProductForm((current) => ({ ...current, tipo: e.target.value as CatalogType }))}
              >
                <option value="bien">Bien</option>
                <option value="servicio">Servicio</option>
              </select>
            </div>
            <div className="field full">
              <label htmlFor="producto-descripcion-principal">Descripción</label>
              <input
                id="producto-descripcion-principal"
                value={productForm.nombre}
                onChange={(e) => setProductForm((current) => ({ ...current, nombre: e.target.value }))}
                maxLength={120}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="producto-unidad">Unidad de medida</label>
              <select
                id="producto-unidad"
                value={productForm.unidad_medida}
                onChange={(e) => setProductForm((current) => ({ ...current, unidad_medida: e.target.value }))}
              >
                {measurementUnits.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
                <option value={OTHER_UNIT}>Otra…</option>
              </select>
            </div>
            {productForm.unidad_medida === OTHER_UNIT ? (
              <div className="field">
                <label htmlFor="producto-otra-unidad">Especifica la unidad</label>
                <input
                  id="producto-otra-unidad"
                  value={productForm.unidad_otro}
                  onChange={(e) => setProductForm((current) => ({ ...current, unidad_otro: e.target.value }))}
                  maxLength={30}
                  required
                />
              </div>
            ) : null}
            <div className="field">
              <label htmlFor="producto-precio">Valor unitario (S/)</label>
              <input
                id="producto-precio"
                type="number"
                min="0"
                max="1000000"
                step="0.01"
                value={productForm.precio}
                onChange={(e) => setProductForm((current) => ({ ...current, precio: e.target.value }))}
                required
              />
            </div>
            {!productForm.id && productForm.tipo === "bien" ? (
              <div className="field">
                <label htmlFor="producto-stock">Stock inicial</label>
                <input
                  id="producto-stock"
                  type="number"
                  min="0"
                  max="1000000000"
                  step="0.001"
                  value={productForm.stock}
                  onChange={(e) => setProductForm((current) => ({ ...current, stock: e.target.value }))}
                  required
                />
              </div>
            ) : null}
            <div className="field full">
              <label htmlFor="producto-detalle">Detalle adicional (opcional)</label>
              <textarea
                id="producto-detalle"
                value={productForm.descripcion}
                onChange={(e) => setProductForm((current) => ({ ...current, descripcion: e.target.value }))}
                maxLength={500}
                rows={2}
              />
            </div>
          </div>
          <div className="actions" style={{ marginTop: ".75rem" }}>
            <button type="submit" className="btn">
              {productForm.id ? "Guardar cambios" : "Agregar al catálogo"}
            </button>
            <button type="button" className="btn secondary" onClick={() => setProductDialogOpen(false)}>
              Cancelar
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(selectedProduct)}
        title={`Ajustar stock${selectedProduct ? ` · ${selectedProduct.nombre}` : ""}`}
        onClose={() => setSelectedProduct(null)}
      >
        {selectedProduct ? (
          <form className="inventory-form" onSubmit={saveMovement}>
            <p>Existencia actual: <strong>{formatStock(selectedProduct.stock_milesimas)} {selectedProduct.unidad_medida}</strong></p>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="movimiento-tipo">Tipo</label>
                <select id="movimiento-tipo" value={movementType} onChange={(e) => setMovementType(e.target.value as "entrada" | "salida")}>
                  <option value="entrada">Ingreso de stock</option>
                  <option value="salida">Salida / merma</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="movimiento-cantidad">Cantidad ({selectedProduct.unidad_medida})</label>
                <input id="movimiento-cantidad" type="number" min="0.001" max="1000000000" step="0.001" value={movementQuantity} onChange={(e) => setMovementQuantity(e.target.value)} required />
              </div>
              <div className="field full">
                <label htmlFor="movimiento-motivo">Motivo</label>
                <input id="movimiento-motivo" value={movementReason} onChange={(e) => setMovementReason(e.target.value)} maxLength={200} required />
              </div>
            </div>
            <div className="actions" style={{ marginTop: ".75rem" }}>
              <button type="submit" className="btn">Guardar movimiento</button>
              <button type="button" className="btn secondary" onClick={() => setSelectedProduct(null)}>Cancelar</button>
            </div>
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
