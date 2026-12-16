"use client";

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { ModalForm, SubmitRow, apiJson, onDigitsOnly } from "@/components/ui";
import type { Cliente } from "@/lib/types";
import { ESPECIES, labelEspecie } from "@/lib/types";
import { useAuth } from "@/hooks/useAuth";
import { validateClienteFields } from "@/lib/validation";
import { Eye, Pencil, Plus, Trash2 } from "lucide-react";

const empty = {
  id: 0,
  nombre: "",
  dni: "",
  tipo_documento: "DNI",
  numero_documento: "",
  telefono: "",
  email: "",
  direccion: "",
  nombres: "",
  apellido_paterno: "",
  apellido_materno: "",
  nombre_comercial: "",
  estado_contribuyente: "",
  condicion_domicilio: "",
  departamento: "",
  provincia: "",
  distrito: "",
  notas: "",
};

export default function ClientesPage() {
  const { canDelete } = useAuth();
  const [items, setItems] = useState<Cliente[]>([]);
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(empty);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [petError, setPetError] = useState("");

  async function load(search = q) {
    const data = await apiJson<Cliente[]>(
      `/api/clientes${search ? `?q=${encodeURIComponent(search)}` : ""}`
    );
    setItems(data);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>, close: () => void) {
    e.preventDefault();
    setFormError("");
    const fd = new FormData(e.currentTarget);
    const idValue = String(fd.get("id") || "");
    const payload = {
      id: idValue ? Number(idValue) : undefined,
      nombre: String(fd.get("nombre") || ""),
      tipo_documento: String(fd.get("tipo_documento") || "DNI"),
      numero_documento: String(fd.get("numero_documento") || ""),
      telefono: String(fd.get("telefono") || ""),
      email: String(fd.get("email") || ""),
      direccion: String(fd.get("direccion") || ""),
      nombres: String(fd.get("nombres") || ""),
      apellido_paterno: String(fd.get("apellido_paterno") || ""),
      apellido_materno: String(fd.get("apellido_materno") || ""),
      nombre_comercial: String(fd.get("nombre_comercial") || ""),
      estado_contribuyente: String(fd.get("estado_contribuyente") || ""),
      condicion_domicilio: String(fd.get("condicion_domicilio") || ""),
      departamento: String(fd.get("departamento") || ""),
      provincia: String(fd.get("provincia") || ""),
      distrito: String(fd.get("distrito") || ""),
      notas: String(fd.get("notas") || ""),
    };

    const invalid = validateClienteFields(payload);
    if (invalid) {
      setFormError(invalid);
      return;
    }

    try {
      await apiJson("/api/clientes", {
        method: payload.id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      close();
      setEditing(empty);
      setFormError("");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "No se pudo guardar");
    }
  }

  async function onSubmitMascota(
    e: FormEvent<HTMLFormElement>,
    clienteId: number,
    close: () => void
  ) {
    e.preventDefault();
    setPetError("");
    const fd = new FormData(e.currentTarget);
    const peso = String(fd.get("peso_kg") || "");
    const payload = {
      cliente_id: clienteId,
      nombre: String(fd.get("nombre") || ""),
      especie: String(fd.get("especie") || "perro"),
      raza: String(fd.get("raza") || ""),
      sexo: String(fd.get("sexo") || "desconocido"),
      fecha_nacimiento: String(fd.get("fecha_nacimiento") || ""),
      color: String(fd.get("color") || ""),
      peso_kg: peso ? Number(peso) : null,
      microchip: String(fd.get("microchip") || ""),
      notas: String(fd.get("notas") || ""),
      importante: String(fd.get("importante") || ""),
      activo: 1,
    };

    try {
      await apiJson("/api/mascotas", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      close();
    } catch (err) {
      setPetError(err instanceof Error ? err.message : "No se pudo guardar");
    }
  }

  async function remove(id: number) {
    if (!confirm("¿Eliminar cliente y sus mascotas asociadas?")) return;
    await apiJson(`/api/clientes?id=${id}`, { method: "DELETE" });
    await load();
  }

  function clienteFields(defaults: typeof empty) {
    return (
      <div className="form-grid">
        <div className="field">
          <label>Nombre</label>
          <input name="nombre" required defaultValue={defaults.nombre} />
        </div>
        <div className="field">
          <label>Tipo de documento</label>
          <select name="tipo_documento" defaultValue={defaults.tipo_documento}>
            <option value="DNI">DNI</option>
            <option value="RUC">RUC</option>
          </select>
        </div>
        <div className="field">
          <label>Número de documento</label>
          <input
            name="numero_documento"
            required
            inputMode="numeric"
            pattern="\d{8,11}"
            maxLength={11}
            placeholder="DNI: 12345678 · RUC: 20123456789"
            title="DNI de 8 o RUC de 11 dígitos, según el tipo seleccionado"
            defaultValue={defaults.numero_documento || defaults.dni}
            onInput={(e) => onDigitsOnly(e, 11)}
          />
        </div>
        <div className="field">
          <label>Celular (9 dígitos)</label>
          <input
            name="telefono"
            required
            inputMode="numeric"
            pattern="\d{9}"
            maxLength={9}
            placeholder="987654321"
            title="Exactamente 9 dígitos"
            defaultValue={defaults.telefono}
            onInput={(e) => onDigitsOnly(e, 9)}
          />
        </div>
        <div className="field">
          <label>Email</label>
          <input
            name="email"
            type="email"
            required
            placeholder="nombre@dominio.com"
            pattern="[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}"
            title="Formato de correo: nombre@dominio.com"
            defaultValue={defaults.email}
          />
        </div>
        <div className="field full">
          <label>Dirección</label>
          <input name="direccion" defaultValue={defaults.direccion} />
        </div>
        <details className="field full">
          <summary>Datos fiscales complementarios</summary>
          <div className="form-grid" style={{ marginTop: ".75rem" }}>
            <div className="field">
              <label>Nombres</label>
              <input name="nombres" maxLength={120} defaultValue={defaults.nombres} />
            </div>
            <div className="field">
              <label>Apellido paterno</label>
              <input name="apellido_paterno" maxLength={120} defaultValue={defaults.apellido_paterno} />
            </div>
            <div className="field">
              <label>Apellido materno</label>
              <input name="apellido_materno" maxLength={120} defaultValue={defaults.apellido_materno} />
            </div>
            <div className="field">
              <label>Nombre comercial</label>
              <input name="nombre_comercial" maxLength={160} defaultValue={defaults.nombre_comercial} />
            </div>
            <div className="field">
              <label>Estado del contribuyente</label>
              <input name="estado_contribuyente" maxLength={80} defaultValue={defaults.estado_contribuyente} />
            </div>
            <div className="field">
              <label>Condición del domicilio fiscal</label>
              <input name="condicion_domicilio" maxLength={80} defaultValue={defaults.condicion_domicilio} />
            </div>
            <div className="field">
              <label>Departamento</label>
              <input name="departamento" maxLength={100} defaultValue={defaults.departamento} />
            </div>
            <div className="field">
              <label>Provincia</label>
              <input name="provincia" maxLength={100} defaultValue={defaults.provincia} />
            </div>
            <div className="field">
              <label>Distrito</label>
              <input name="distrito" maxLength={100} defaultValue={defaults.distrito} />
            </div>
          </div>
        </details>
        <div className="field full">
          <label>Notas</label>
          <textarea name="notas" defaultValue={defaults.notas} />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Clientes</h2>
          <p>Base de dueños y datos de contacto</p>
        </div>
        <ModalForm
          title={editing.id ? "Editar cliente" : "Nuevo cliente"}
          triggerLabel={
            <>
              <Plus className="mobile-action-icon" size={18} aria-hidden="true" />
              <span className="mobile-action-text">Nuevo cliente</span>
            </>
          }
          triggerAriaLabel="Nuevo cliente"
          triggerClassName="btn icon-action"
          onOpen={() => {
            setEditing(empty);
            setFormError("");
          }}
        >
          {(close) => (
            <form onSubmit={(e) => onSubmit(e, close)}>
              <input type="hidden" name="id" value={editing.id || ""} />
              {clienteFields(editing)}
              {formError ? (
                <p style={{ color: "var(--danger)" }}>{formError}</p>
              ) : null}
              <SubmitRow onCancel={close} />
            </form>
          )}
        </ModalForm>
      </div>

      <div className="toolbar">
        <input
          className="search"
          placeholder="Buscar por nombre, DNI, teléfono o email"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") load();
          }}
        />
        <button type="button" className="btn secondary" onClick={() => load()}>
          Buscar
        </button>
      </div>

      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}

      <section className="panel">
        <div className="table-wrap">
          {items.length === 0 ? (
            <div className="empty">No hay clientes registrados.</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Nombre</th>
                  <th>Documento</th>
                  <th>Teléfono</th>
                  <th>Email</th>
                  <th>Dirección</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.nombre}
                    </td>
                    <td>
                      {c.numero_documento
                        ? `${c.tipo_documento} ${c.numero_documento}`
                        : c.dni || "—"}
                    </td>
                    <td>{c.telefono || "—"}</td>
                    <td>{c.email || "—"}</td>
                    <td>{c.direccion || "—"}</td>
                    <td>
                      <div className="actions">
                        <Link
                          className="btn small icon-action"
                          href={`/mascotas?clienteId=${c.id}`}
                          aria-label="Ver mascotas"
                          title="Ver mascotas"
                        >
                          <Eye className="mobile-action-icon" size={18} aria-hidden="true" />
                          <span className="mobile-action-text">Ver mascotas</span>
                        </Link>
                        <ModalForm
                          title={`Nueva mascota · ${c.nombre}`}
                          triggerLabel={
                            <>
                              <Plus className="mobile-action-icon" size={18} aria-hidden="true" />
                              <span className="mobile-action-text">Nueva mascota</span>
                            </>
                          }
                          triggerAriaLabel="Nueva mascota"
                          triggerClassName="btn secondary small icon-action"
                          onOpen={() => setPetError("")}
                        >
                          {(close) => (
                            <form
                              key={`pet-${c.id}`}
                              onSubmit={(e) => onSubmitMascota(e, c.id, close)}
                            >
                              <div className="form-grid">
                                <div className="field full">
                                  <label>Dueño</label>
                                  <input value={c.nombre} disabled readOnly />
                                </div>
                                <div className="field">
                                  <label>Nombre</label>
                                  <input name="nombre" required autoFocus />
                                </div>
                                <div className="field">
                                  <label>Especie</label>
                                  <select name="especie" defaultValue="perro">
                                    {ESPECIES.map((esp) => (
                                      <option key={esp} value={esp}>
                                        {labelEspecie(esp)}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="field">
                                  <label>Raza</label>
                                  <input name="raza" />
                                </div>
                                <div className="field">
                                  <label>Sexo</label>
                                  <select name="sexo" defaultValue="desconocido">
                                    <option value="macho">Macho</option>
                                    <option value="hembra">Hembra</option>
                                    <option value="desconocido">
                                      Desconocido
                                    </option>
                                  </select>
                                </div>
                                <div className="field">
                                  <label>Fecha de nacimiento</label>
                                  <input type="date" name="fecha_nacimiento" />
                                </div>
                                <div className="field">
                                  <label>Color</label>
                                  <input name="color" />
                                </div>
                                <div className="field">
                                  <label>Peso (kg)</label>
                                  <input
                                    name="peso_kg"
                                    type="number"
                                    step="0.1"
                                  />
                                </div>
                                <div className="field">
                                  <label>Microchip</label>
                                  <input name="microchip" />
                                </div>
                                <div className="field full">
                                  <label>Importante</label>
                                  <textarea
                                    name="importante"
                                    rows={2}
                                    placeholder="Alergias, enfermedades, cuidados especiales..."
                                  />
                                </div>
                                <div className="field full">
                                  <label>Notas</label>
                                  <textarea name="notas" />
                                </div>
                              </div>
                              {petError ? (
                                <p style={{ color: "var(--danger)" }}>
                                  {petError}
                                </p>
                              ) : null}
                              <SubmitRow
                                onCancel={close}
                                submitLabel="Guardar mascota"
                              />
                            </form>
                          )}
                        </ModalForm>
                        <ModalForm
                          title="Editar cliente"
                          triggerLabel={
                            <>
                              <Pencil className="mobile-action-icon" size={17} aria-hidden="true" />
                              <span className="mobile-action-text">Editar</span>
                            </>
                          }
                          triggerAriaLabel="Editar cliente"
                          triggerClassName="btn secondary small icon-action"
                          onOpen={() => {
                            setFormError("");
                            setEditing({
                              id: c.id,
                              nombre: c.nombre,
                              dni: c.dni || "",
                              tipo_documento: c.tipo_documento || "DNI",
                              numero_documento: c.numero_documento || c.dni || "",
                              telefono: c.telefono || "",
                              email: c.email || "",
                              direccion: c.direccion || "",
                              nombres: c.nombres || "",
                              apellido_paterno: c.apellido_paterno || "",
                              apellido_materno: c.apellido_materno || "",
                              nombre_comercial: c.nombre_comercial || "",
                              estado_contribuyente: c.estado_contribuyente || "",
                              condicion_domicilio: c.condicion_domicilio || "",
                              departamento: c.departamento || "",
                              provincia: c.provincia || "",
                              distrito: c.distrito || "",
                              notas: c.notas || "",
                            });
                          }}
                        >
                          {(close) => (
                            <form
                              key={c.id}
                              onSubmit={(e) => onSubmit(e, close)}
                            >
                              <input type="hidden" name="id" value={c.id} />
                              {clienteFields({
                                id: c.id,
                                nombre: c.nombre,
                                dni: c.dni || "",
                                tipo_documento: c.tipo_documento || "DNI",
                                numero_documento: c.numero_documento || c.dni || "",
                                telefono: c.telefono || "",
                                email: c.email || "",
                                direccion: c.direccion || "",
                                nombres: c.nombres || "",
                                apellido_paterno: c.apellido_paterno || "",
                                apellido_materno: c.apellido_materno || "",
                                nombre_comercial: c.nombre_comercial || "",
                                estado_contribuyente: c.estado_contribuyente || "",
                                condicion_domicilio: c.condicion_domicilio || "",
                                departamento: c.departamento || "",
                                provincia: c.provincia || "",
                                distrito: c.distrito || "",
                                notas: c.notas || "",
                              })}
                              {formError ? (
                                <p style={{ color: "var(--danger)" }}>
                                  {formError}
                                </p>
                              ) : null}
                              <SubmitRow onCancel={close} />
                            </form>
                          )}
                        </ModalForm>
                        {canDelete ? (
                          <button
                            type="button"
                            className="btn danger small icon-action"
                            aria-label="Eliminar cliente"
                            title="Eliminar cliente"
                            onClick={() => remove(c.id)}
                          >
                            <Trash2 className="mobile-action-icon" size={17} aria-hidden="true" />
                            <span className="mobile-action-text">Eliminar</span>
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}
