import { NextRequest, NextResponse } from "next/server";
import { validatePeruDocument } from "@/lib/billing";
import { lookupCustomerDocument } from "@/lib/customer-lookup";
import { requireApiUser } from "@/lib/api-auth";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  const type = req.nextUrl.searchParams.get("tipo") || "";
  const number = (req.nextUrl.searchParams.get("numero") || "").replace(/\D/g, "");
  if (type !== "DNI" && type !== "RUC") {
    return NextResponse.json({ error: "Tipo de documento inválido" }, { status: 400 });
  }
  const validationError = validatePeruDocument(type, number);
  if (validationError) {
    return NextResponse.json({ error: validationError }, { status: 400 });
  }
  if (!process.env.CUSTOMER_LOOKUP_URL?.trim()) {
    return NextResponse.json(
      { error: "Consulta automática no configurada. Puedes completar los datos manualmente." },
      { status: 503 }
    );
  }
  try {
    const result = await lookupCustomerDocument(type, number);
    if (!result) {
      return NextResponse.json(
        { error: "Consulta automática no disponible. Completa los datos manualmente." },
        { status: 503 }
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? `No se pudo consultar: ${error.message}`
            : "No se pudo consultar; completa los datos manualmente.",
      },
      { status: 502 }
    );
  }
}
