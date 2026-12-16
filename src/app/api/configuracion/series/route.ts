import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { canManageUsers } from "@/lib/permissions";
import {
  createSerie,
  deactivateSerie,
  listSeries,
  parseSerieInput,
  updateSerie,
} from "@/lib/tax-config";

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
  return NextResponse.json(listSeries());
}

export async function POST(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  try {
    const input = parseSerieInput(await req.json());
    const id = createSerie(input);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo guardar la serie";
    const duplicate = message.includes("UNIQUE constraint failed");
    return NextResponse.json(
      { error: duplicate ? "La serie ya existe para ese emisor y tipo" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}

export async function PUT(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  const body: unknown = await req.json();
  if (!isRecord(body)) {
    return NextResponse.json({ error: "Datos de serie inválidos" }, { status: 400 });
  }
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID de serie inválido" }, { status: 400 });
  }
  try {
    const input = parseSerieInput(body);
    const result = updateSerie(id, input);
    if (!result.changes) {
      return NextResponse.json({ error: "Serie no encontrada" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo actualizar la serie";
    const duplicate = message.includes("UNIQUE constraint failed");
    return NextResponse.json(
      { error: duplicate ? "La serie ya existe para ese emisor y tipo" : message },
      { status: duplicate ? 409 : 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const gate = await adminGate();
  if (gate) return gate;
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "ID de serie inválido" }, { status: 400 });
  }
  const result = deactivateSerie(id);
  if (!result.changes) {
    return NextResponse.json({ error: "Serie no encontrada" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
