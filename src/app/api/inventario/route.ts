import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import {
  listCatalogoItems,
  listInventoryMovements,
  recordInventoryMovement,
} from "@/lib/queries";

export const runtime = "nodejs";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  return NextResponse.json({
    items: listCatalogoItems(user.rol === "admin"),
    movements: listInventoryMovements(),
  });
}

export async function POST(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json(
      { error: "Solo el administrador puede ajustar el inventario" },
      { status: 403 }
    );
  }
  const body = asRecord(await req.json());
  if (!body) return NextResponse.json({ error: "Datos inválidos" }, { status: 400 });

  const itemId = Number(body.catalogo_item_id);
  const type = body.tipo;
  const quantity = Number(body.cantidad);
  const reason = typeof body.motivo === "string" ? body.motivo.trim() : "";
  const quantityMilesimas = Math.round(quantity * 1000);
  if (
    !Number.isInteger(itemId) ||
    itemId <= 0 ||
    (type !== "entrada" && type !== "salida") ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isSafeInteger(quantityMilesimas) ||
    Math.abs(quantity * 1000 - quantityMilesimas) > 0.000001 ||
    quantityMilesimas > 1_000_000_000_000 ||
    !reason ||
    reason.length > 200
  ) {
    return NextResponse.json(
      { error: "Revisa producto, tipo, cantidad y motivo del movimiento" },
      { status: 400 }
    );
  }

  try {
    const result = recordInventoryMovement({
      catalogo_item_id: itemId,
      tipo: type,
      cantidad_milesimas: quantityMilesimas,
      motivo: reason,
      usuario_id: user.id,
    });
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo ajustar el inventario" },
      { status: 400 }
    );
  }
}
