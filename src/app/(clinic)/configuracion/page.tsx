"use client";

import { FormEvent, useEffect, useState } from "react";
import { apiJson } from "@/components/ui";
import { useAuth } from "@/hooks/useAuth";
import type { EmisorTributario, SerieTributaria } from "@/lib/types";

type EmisorForm = {
  id: number;
  ruc: string;
  razon_social: string;
  nombre_comercial: string;
  direccion: string;
  regimen_tributario: string;
  ambiente: "pruebas" | "produccion";
  activo: number;
};

type SerieForm = {
  id: number;
  emisor_id: string;
  tipo_comprobante: SerieTributaria["tipo_comprobante"];
  serie: string;
  siguiente_correlativo: string;
  activo: number;
};

const emptyEmisor: EmisorForm = {
  id: 0,
  ruc: "",
  razon_social: "",
  nombre_comercial: "",
  direccion: "",
  regimen_tributario: "",
  ambiente: "pruebas",
  activo: 1,
};

const emptySerie: SerieForm = {
  id: 0,
  emisor_id: "",
  tipo_comprobante: "factura",
  serie: "",
  siguiente_correlativo: "1",
  activo: 1,
};

const documentTypeLabels: Record<SerieTributaria["tipo_comprobante"], string> = {
  factura: "Factura",
  boleta: "Boleta",
  nota_credito: "Nota de crédito",
  nota_debito: "Nota de débito",
};

export default function ConfiguracionPage() {
  const { user, loading } = useAuth();
  const [emitters, setEmitters] = useState<EmisorTributario[]>([]);
  const [series, setSeries] = useState<SerieTributaria[]>([]);
  const [sunatStatus, setSunatStatus] = useState<{
    enabled: boolean;
    counts: Array<{ estado: string; count: number }>;
  } | null>(null);
  const [emitterForm, setEmitterForm] = useState(emptyEmisor);
  const [seriesForm, setSeriesForm] = useState(emptySerie);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    const [emitterData, seriesData, sunatData] = await Promise.all([
      apiJson<EmisorTributario[]>("/api/configuracion/emisores"),
      apiJson<SerieTributaria[]>("/api/configuracion/series"),
      apiJson<{ enabled: boolean; counts: Array<{ estado: string; count: number }> }>(
        "/api/sunat/trabajos"
      ),
    ]);
    setEmitters(emitterData);
    setSeries(seriesData);
    setSunatStatus(sunatData);
  }

  async function runSunatWorker(dailySummary = false) {
    setError("");
    setNotice("");
    try {
      const result = await apiJson<{ processed: number }>(
        "/api/sunat/trabajos",
        {
          method: "POST",
          body: JSON.stringify({
            dailySummary,
            date: new Date().toLocaleDateString("en-CA"),
          }),
        }
      );
      setNotice(`Cola SUNAT ejecutada: ${result.processed} trabajo(s).`);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo ejecutar la cola SUNAT.");
    }
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function saveEmitter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const payload = {
      ...emitterForm,
      ruc: emitterForm.ruc.replace(/\D/g, ""),
    };
    try {
      await apiJson("/api/configuracion/emisores", {
        method: emitterForm.id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      setEmitterForm(emptyEmisor);
      setNotice("Emisor guardado. Esta configuración todavía no emite documentos.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar el emisor.");
    }
  }

  async function saveSeries(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    const payload = {
      ...seriesForm,
      emisor_id: Number(seriesForm.emisor_id),
      siguiente_correlativo: Number(seriesForm.siguiente_correlativo),
    };
    try {
      await apiJson("/api/configuracion/series", {
        method: seriesForm.id ? "PUT" : "POST",
        body: JSON.stringify(payload),
      });
      setSeriesForm({ ...emptySerie, emisor_id: seriesForm.emisor_id });
      setNotice("Serie guardada. El correlativo no se consume hasta implementar la emisión.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la serie.");
    }
  }

  async function toggleEmitter(emitter: EmisorTributario) {
    setError("");
    setNotice("");
    try {
      await apiJson("/api/configuracion/emisores", {
        method: "PUT",
        body: JSON.stringify({
          ...emitter,
          activo: emitter.activo ? 0 : 1,
        }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar el estado del emisor.");
    }
  }

  async function toggleSeries(item: SerieTributaria) {
    setError("");
    setNotice("");
    try {
      await apiJson("/api/configuracion/series", {
        method: "PUT",
        body: JSON.stringify({
          ...item,
          activo: item.activo ? 0 : 1,
        }),
      });
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cambiar el estado de la serie.");
    }
  }

  if (loading) return <p>Cargando configuración…</p>;
  if (!user || user.rol !== "admin") {
    return <p>Solo el administrador puede configurar los datos tributarios.</p>;
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2>Configuración tributaria</h2>
          <p>Emisores y series documentales, sin almacenar credenciales ni certificados.</p>
        </div>
      </div>

      <div className="notice" style={{ border: "1px solid var(--warn)", padding: "1rem", borderRadius: 10, marginBottom: "1rem" }}>
        <strong>Emisión desactivada.</strong>
        <div>Estos datos son preparación. No se asignan correlativos ni se transmiten documentos a SUNAT.</div>
        <div>Guarda cada RUC como emisor separado; desactiva el anterior para conservar su historial.</div>
      </div>
      {error ? <p style={{ color: "var(--danger)" }}>{error}</p> : null}
      {notice ? <p style={{ color: "var(--ok)" }}>{notice}</p> : null}

      <section className="panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
        <h3>Integración SUNAT</h3>
        <p>
          Estado: <strong>{sunatStatus?.enabled ? "habilitado" : "desactivado"}</strong>.
          Los envíos reales requieren `SUNAT_ENABLED=1`, Clave SOL secundaria,
          certificado digital comunicado y homologación aprobada.
        </p>
        {sunatStatus?.counts?.length ? (
          <p>
            Cola: {sunatStatus.counts.map((item) =>
              `${item.estado} (${item.count})`
            ).join(", ")}
          </p>
        ) : (
          <p>Cola sin trabajos registrados.</p>
        )}
        <div className="actions">
          <button type="button" className="secondary" onClick={() => runSunatWorker(false)}>
            Ejecutar cola ahora
          </button>
          <button type="button" className="secondary" onClick={() => runSunatWorker(true)}>
            Generar resumen diario y ejecutar cola
          </button>
        </div>
      </section>

      <section className="panel" style={{ padding: "1rem", marginBottom: "1.25rem" }}>
        <h3>{emitterForm.id ? "Editar emisor" : "Agregar emisor"}</h3>
        <form onSubmit={saveEmitter}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="emisor-ruc">RUC</label>
              <input
                id="emisor-ruc"
                required
                inputMode="numeric"
                maxLength={11}
                value={emitterForm.ruc}
                disabled={Boolean(emitterForm.id)}
                onChange={(e) => setEmitterForm((current) => ({
                  ...current,
                  ruc: e.target.value.replace(/\D/g, "").slice(0, 11),
                }))}
              />
              {emitterForm.id ? <small>El RUC registrado es inmutable; agrega otro emisor para cambiarlo.</small> : null}
            </div>
            <div className="field">
              <label htmlFor="emisor-razon-social">Razón social</label>
              <input id="emisor-razon-social" required maxLength={160} value={emitterForm.razon_social} onChange={(e) => setEmitterForm((current) => ({ ...current, razon_social: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="emisor-nombre-comercial">Nombre comercial</label>
              <input id="emisor-nombre-comercial" maxLength={160} value={emitterForm.nombre_comercial} onChange={(e) => setEmitterForm((current) => ({ ...current, nombre_comercial: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="emisor-direccion">Domicilio fiscal</label>
              <input id="emisor-direccion" required maxLength={250} value={emitterForm.direccion} onChange={(e) => setEmitterForm((current) => ({ ...current, direccion: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="emisor-regimen">Régimen tributario</label>
              <input id="emisor-regimen" required maxLength={100} value={emitterForm.regimen_tributario} onChange={(e) => setEmitterForm((current) => ({ ...current, regimen_tributario: e.target.value }))} />
            </div>
            <div className="field">
              <label htmlFor="emisor-ambiente">Ambiente configurado</label>
              <select id="emisor-ambiente" value={emitterForm.ambiente} onChange={(e) => setEmitterForm((current) => ({ ...current, ambiente: e.target.value as EmisorForm["ambiente"] }))}>
                <option value="pruebas">Pruebas</option>
                <option value="produccion">Producción (no activa envíos)</option>
              </select>
            </div>
          </div>
          <div className="actions" style={{ marginTop: ".75rem" }}>
            <button type="submit" className="btn">{emitterForm.id ? "Guardar cambios" : "Agregar emisor"}</button>
            {emitterForm.id ? <button type="button" className="btn secondary" onClick={() => setEmitterForm(emptyEmisor)}>Cancelar edición</button> : null}
          </div>
        </form>

        <div className="table-wrap" style={{ marginTop: "1rem" }}>
          {emitters.length ? (
            <table>
              <thead><tr><th>RUC</th><th>Razón social</th><th>Régimen</th><th>Ambiente</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>{emitters.map((emitter) => (
                <tr key={emitter.id}>
                  <td>{emitter.ruc}</td>
                  <td>{emitter.razon_social}</td>
                  <td>{emitter.regimen_tributario}</td>
                  <td>{emitter.ambiente === "pruebas" ? "Pruebas" : "Producción (sin envío)"}</td>
                  <td>{emitter.activo ? "Activo" : "Inactivo"}</td>
                  <td>
                    <div className="actions">
                      <button type="button" className="btn secondary small" onClick={() => setEmitterForm({
                        id: emitter.id,
                        ruc: emitter.ruc,
                        razon_social: emitter.razon_social,
                        nombre_comercial: emitter.nombre_comercial || "",
                        direccion: emitter.direccion,
                        regimen_tributario: emitter.regimen_tributario,
                        ambiente: emitter.ambiente,
                        activo: emitter.activo,
                      })}>Editar</button>
                      <button type="button" className="btn secondary small" onClick={() => toggleEmitter(emitter)}>
                        {emitter.activo ? "Desactivar" : "Reactivar"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="empty">Todavía no hay emisores configurados.</p>}
        </div>
      </section>

      <section className="panel" style={{ padding: "1rem" }}>
        <h3>{seriesForm.id ? "Editar serie" : "Configurar serie"}</h3>
        <form onSubmit={saveSeries}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="serie-emisor">Emisor</label>
              <select id="serie-emisor" required value={seriesForm.emisor_id} onChange={(e) => setSeriesForm((current) => ({ ...current, emisor_id: e.target.value }))}>
                <option value="">Selecciona un emisor</option>
                {emitters.map((emitter) => (
                  <option key={emitter.id} value={emitter.id}>{emitter.ruc} · {emitter.razon_social}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="serie-tipo">Tipo de comprobante</label>
              <select id="serie-tipo" value={seriesForm.tipo_comprobante} onChange={(e) => setSeriesForm((current) => ({ ...current, tipo_comprobante: e.target.value as SerieForm["tipo_comprobante"] }))}>
                {Object.entries(documentTypeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="serie-codigo">Serie</label>
              <input id="serie-codigo" required maxLength={10} value={seriesForm.serie} onChange={(e) => setSeriesForm((current) => ({ ...current, serie: e.target.value.trim().toUpperCase() }))} />
            </div>
            <div className="field">
              <label htmlFor="serie-correlativo">Siguiente correlativo</label>
              <input id="serie-correlativo" required type="number" min="1" step="1" value={seriesForm.siguiente_correlativo} onChange={(e) => setSeriesForm((current) => ({ ...current, siguiente_correlativo: e.target.value }))} />
              <small>Solo configuración; el correlativo no se reserva ni se incrementa todavía.</small>
            </div>
          </div>
          <div className="actions" style={{ marginTop: ".75rem" }}>
            <button type="submit" className="btn" disabled={!emitters.length}>{seriesForm.id ? "Guardar serie" : "Agregar serie"}</button>
            {seriesForm.id ? <button type="button" className="btn secondary" onClick={() => setSeriesForm(emptySerie)}>Cancelar edición</button> : null}
          </div>
        </form>

        <div className="table-wrap" style={{ marginTop: "1rem" }}>
          {series.length ? (
            <table>
              <thead><tr><th>Emisor</th><th>Tipo</th><th>Serie</th><th>Siguiente correlativo</th><th>Estado</th><th>Acciones</th></tr></thead>
              <tbody>{series.map((item) => (
                <tr key={item.id}>
                  <td>{item.emisor_ruc} · {item.emisor_razon_social}</td>
                  <td>{documentTypeLabels[item.tipo_comprobante]}</td>
                  <td>{item.serie}</td>
                  <td>{item.siguiente_correlativo}</td>
                  <td>{item.activo ? "Activa" : "Inactiva"}</td>
                  <td>
                    <div className="actions">
                      <button type="button" className="btn secondary small" onClick={() => setSeriesForm({
                        id: item.id,
                        emisor_id: String(item.emisor_id),
                        tipo_comprobante: item.tipo_comprobante,
                        serie: item.serie,
                        siguiente_correlativo: String(item.siguiente_correlativo),
                        activo: item.activo,
                      })}>Editar</button>
                      <button type="button" className="btn secondary small" onClick={() => toggleSeries(item)}>
                        {item.activo ? "Desactivar" : "Reactivar"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="empty">Todavía no hay series configuradas.</p>}
        </div>
      </section>
    </>
  );
}
