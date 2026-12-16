import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { getComprobante } from "@/lib/queries";

export const runtime = "nodejs";

function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatMoney(cents: number) {
  return (cents / 100).toLocaleString("es-PE", {
    style: "currency",
    currency: "PEN",
  });
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Documento inválido" }, { status: 400 });
  }
  const receipt = getComprobante(id);
  if (!receipt) {
    return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });
  }

  const rows = (receipt.detalles || [])
    .map(
      (line) => `<tr>
        <td>${escapeHtml(line.concepto)}</td>
        <td>${(line.cantidad_milesimas / 1000).toFixed(3).replace(/\.?0+$/, "")}</td>
        <td>${formatMoney(line.precio_unitario_centimos)}</td>
        <td>${formatMoney(line.descuento_centimos)}</td>
        <td>${formatMoney(line.igv_centimos)}</td>
        <td>${formatMoney(line.total_centimos)}</td>
      </tr>`
    )
    .join("");
  const personDocument = receipt.cliente_numero_documento
    ? `${receipt.cliente_tipo_documento} ${receipt.cliente_numero_documento}`
    : "Sin documento";
  const html = `<!doctype html>
  <html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
  <title>Documento interno ${receipt.id}</title>
  <style>
    body{font:14px Arial,sans-serif;color:#17211c;max-width:900px;margin:32px auto;padding:0 20px}
    h1{font-size:22px;margin-bottom:4px} .warning{border:2px solid #a33;padding:12px;color:#8a1c13;font-weight:bold}
    table{width:100%;border-collapse:collapse;margin-top:24px} th,td{padding:9px;border-bottom:1px solid #ccd5d0;text-align:left}
    .totals{margin:24px 0 0 auto;max-width:320px}.totals div{display:flex;justify-content:space-between;padding:4px}
    .total{font-weight:bold;border-top:2px solid #17211c;margin-top:6px}.muted{color:#57645d}
    @media print{body{margin:0 auto}.no-print{display:none}}
  </style></head><body>
  <button class="no-print" onclick="window.print()">Imprimir / Guardar como PDF</button>
  <h1>${receipt.tipo_comprobante === "boleta" ? "Boleta interna" : "Factura interna"} · INT-${String(receipt.id).padStart(6, "0")}</h1>
  <p class="warning">DOCUMENTO INTERNO — NO ES UN COMPROBANTE ELECTRÓNICO NI CONSTA COMO ACEPTADO POR SUNAT.</p>
  <p><strong>Fecha de registro:</strong> ${escapeHtml(receipt.fecha_emision)}<br>
  <strong>Cliente:</strong> ${escapeHtml(receipt.cliente_nombre)}<br>
  <strong>Documento:</strong> ${escapeHtml(personDocument)}<br>
  <strong>Dirección:</strong> ${escapeHtml(receipt.cliente_direccion || "—")}</p>
  <table><thead><tr><th>Concepto</th><th>Cant.</th><th>Precio</th><th>Descuento</th><th>IGV</th><th>Total</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="totals">
    <div><span>Subtotal</span><span>${formatMoney(receipt.subtotal_centimos)}</span></div>
    <div><span>Descuento</span><span>− ${formatMoney(receipt.descuento_centimos)}</span></div>
    <div><span>IGV</span><span>${formatMoney(receipt.igv_centimos)}</span></div>
    <div class="total"><span>Total</span><span>${formatMoney(receipt.total_centimos)}</span></div>
  </div>
  <p class="muted">Estado: registro interno. La emisión y comunicación con SUNAT no están configuradas.</p>
  </body></html>`;

  const download = req.nextUrl.searchParams.get("descargar") === "1";
  return new NextResponse(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="documento-interno-${id}.html"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
