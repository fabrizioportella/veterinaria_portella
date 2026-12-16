import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import {
  parseBillingSubmission,
  type BillingSubmission,
} from "@/lib/billing-validation";
import { createComprobante, listComprobantes } from "@/lib/queries";
import { enqueueComprobante } from "@/lib/sunat-worker";
import { isSunatEnabled } from "@/lib/sunat-config";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const params = req.nextUrl.searchParams;
  return NextResponse.json(
    listComprobantes({
      from: params.get("from") || undefined,
      to: params.get("to") || undefined,
      tipo: params.get("tipo") || undefined,
      estado: params.get("estado") || undefined,
      q: params.get("q") || undefined,
    })
  );
}

export async function POST(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const body: unknown = await req.json();
  let submission: BillingSubmission;
  try {
    submission = parseBillingSubmission(body);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Datos de venta inválidos" },
      { status: 400 }
    );
  }
  let result: ReturnType<typeof createComprobante>;
  try {
    result = createComprobante({ ...submission, creado_por: user.id });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "No se pudo registrar la venta" },
      { status: 400 }
    );
  }
  let sunat: "desactivado" | "pendiente" = "desactivado";
  if (isSunatEnabled()) {
    try {
      enqueueComprobante(result.id);
      sunat = "pendiente";
    } catch (error) {
      return NextResponse.json(
        {
          id: result.id,
          duplicate: result.duplicate,
          estado: "interno",
          sunat: "desactivado",
          error: error instanceof Error ? error.message : "No se pudo agregar a la cola SUNAT",
        },
        { status: result.duplicate ? 200 : 202 }
      );
    }
  }
  return NextResponse.json(
    { id: result.id, duplicate: result.duplicate, estado: "interno", sunat },
    { status: result.duplicate ? 200 : 201 }
  );
}
