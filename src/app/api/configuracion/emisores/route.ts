import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { canManageUsers } from "@/lib/permissions";
import {
  createEmisor,
  listEmisores,
  parseEmisorInput,
  updateEmisor,
} from "@/lib/tax-config";
import { getDb } from "@/lib/db";

export const runtime = "nodejs";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function adminGate() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (!canManageUsers(user.rol)) {
    return NextResponse.json({ error: "Solo administrador" }, { status: 403 });
  }
  return null;
}

export async function GET() {
  const gate = await adminGate();
  if (gate) return gate;
  return NextResponse.json(listEmisores());
}

export async function POST(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  try {
    const input = parseEmisorInput(await req.json());
    const id = createEmisor(input);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo crear el emisor";
    const duplicate = message.includes("UNIQUE constraint failed");
    return NextResponse.json(
      { error: duplicate ? "Ya existe ese RUC en el ambiente seleccionado" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  const body: unknown = await req.json();
  if (!isRecord(body)) {
    return NextResponse.json({ error: "Datos del emisor inválidos" }, { status: 400 });
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID del emisor inválido" }, { status: 400 });
  }
  try {
    const input = parseEmisorInput(body);
    const result = updateEmisor(id, input);
    if (!result.changes) {
      return NextResponse.json({ error: "Emisor no encontrado" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar el emisor";
    const duplicate = message.includes("UNIQUE constraint failed");
    return NextResponse.json(
      { error: duplicate ? "Ya existe ese RUC en el ambiente seleccionado" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID del emisor inválido" }, { status: 400 });
  }
  const result = getDb()
    .prepare(
      `UPDATE emisores_tributarios
       SET activo = 0, actualizado_en = datetime('now','localtime')
       WHERE id = ?`
    )
    .run(id);
  if (!result.changes) {
    return NextResponse.json({ error: "Emisor no encontrado" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
