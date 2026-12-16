import { NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { getComprobante } from "@/lib/queries";

export const runtime = "nodejs";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ error: "Comprobante inválido" }, { status: 400 });
  }
  const record = getComprobante(id);
  if (!record) {
    return NextResponse.json({ error: "Comprobante no encontrado" }, { status: 404 });
  }
  return NextResponse.json(record);
}
