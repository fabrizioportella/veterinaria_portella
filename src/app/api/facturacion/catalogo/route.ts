import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { toCents } from "@/lib/billing";
import { archiveCatalogoItem, listCatalogoItems, saveCatalogoItem } from "@/lib/queries";

export const runtime = "nodejs";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json(listCatalogoItems(user.rol === "admin"));
}

export async function POST(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json({ error: "Solo el administrador puede editar el catálogo" }, { status: 403 });
  }
  const body = asRecord(await req.json());
  if (!body) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
  const tipo = body.tipo;
  const precio = Number(body.precio);
  const tasa = body.tasa_igv_bp === undefined ? 1800 : Number(body.tasa_igv_bp);
  const stock = body.stock === undefined ? 0 : Number(body.stock);
  const stockMilesimas = Math.round(stock * 1000);
  const codigo = typeof body.codigo === "string" ? body.codigo.trim().toUpperCase() : "";
  const unidadMedida =
    typeof body.unidad_medida === "string" ? body.unidad_medida.trim() : undefined;
  if (
    !nombre ||
    nombre.length > 120 ||
    (tipo !== "servicio" && tipo !== "producto") ||
    (body.codigo !== undefined && (!codigo || codigo.length > 50)) ||
    (body.unidad_medida !== undefined &&
      (!unidadMedida || unidadMedida.length > 30)) ||
    !Number.isFinite(precio) ||
    !Number.isInteger(tasa) ||
    tasa < 0 ||
    tasa > 10000 ||
    !Number.isFinite(stock) ||
    stock < 0 ||
    !Number.isSafeInteger(stockMilesimas) ||
    Math.abs(stock * 1000 - stockMilesimas) > 0.000001 ||
    stockMilesimas > 1_000_000_000_000 ||
    (tipo === "servicio" && stockMilesimas !== 0)
  ) {
    return NextResponse.json(
      { error: "Revisa código, descripción, tipo, unidad, valor unitario y stock inicial" },
      { status: 400 }
    );
  }
  try {
    const id = saveCatalogoItem({
      nombre,
      tipo,
      codigo: body.codigo === undefined ? undefined : codigo,
      descripcion: typeof body.descripcion === "string" ? body.descripcion.slice(0, 500) : "",
      precio_centimos: toCents(precio),
      tasa_igv_bp: tasa,
      unidad_medida: unidadMedida,
      stock_milesimas: stockMilesimas,
      creado_por: user.id,
    });
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo guardar el concepto" },
      { status: 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json({ error: "Solo el administrador puede editar el catálogo" }, { status: 403 });
  }
  const body = asRecord(await req.json());
  if (!body) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });
  const id = Number(body.id);
  const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
  const tipo = body.tipo;
  const precio = Number(body.precio);
  const tasa = body.tasa_igv_bp === undefined ? undefined : Number(body.tasa_igv_bp);
  const codigo = typeof body.codigo === "string" ? body.codigo.trim().toUpperCase() : "";
  const unidadMedida =
    typeof body.unidad_medida === "string" ? body.unidad_medida.trim() : undefined;
  if (
    !Number.isInteger(id) ||
    id <= 0 ||
    !nombre ||
    nombre.length > 120 ||
    (tipo !== "servicio" && tipo !== "producto") ||
    (body.codigo !== undefined && (!codigo || codigo.length > 50)) ||
    (body.unidad_medida !== undefined &&
      (!unidadMedida || unidadMedida.length > 30)) ||
    !Number.isFinite(precio) ||
    (tasa !== undefined &&
      (!Number.isInteger(tasa) || tasa < 0 || tasa > 10000))
  ) {
    return NextResponse.json(
      { error: "Revisa código, descripción, tipo, unidad y valor unitario" },
      { status: 400 }
    );
  }
  try {
    saveCatalogoItem({
      id,
      nombre,
      tipo,
      codigo: body.codigo === undefined ? undefined : codigo,
      descripcion: typeof body.descripcion === "string" ? body.descripcion.slice(0, 500) : "",
      precio_centimos: toCents(precio),
      tasa_igv_bp: tasa,
      unidad_medida: unidadMedida,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo actualizar el concepto" },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json({ error: "Solo el administrador puede editar el catálogo" }, { status: 403 });
  }
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID requerido" }, { status: 400 });
  }
  try {
    archiveCatalogoItem(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo desactivar el concepto" },
      { status: 400 }
    );
  }
}
