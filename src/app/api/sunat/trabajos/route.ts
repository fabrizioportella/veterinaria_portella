import { NextRequest, NextResponse } from "next/server";
import { requireApiUser } from "@/lib/api-auth";
import { getDb } from "@/lib/db";
import { ensureDailySummary, runSunatWorker } from "@/lib/sunat-worker";
import { isSunatEnabled } from "@/lib/sunat-config";

export const runtime = "nodejs";

declare global {
  var __portellaSunatTimer: ReturnType<typeof setInterval> | undefined;
}

if (isSunatEnabled() && !globalThis.__portellaSunatTimer) {
  globalThis.__portellaSunatTimer = setInterval(async () => {
    await runSunatWorker(20);
  }, 60_000);
}

export async function GET() {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json({ error: "Solo administrador" }, { status: 403 });
  }
  const db = getDb();
  const jobs = db
    .prepare(
      `SELECT id, comprobante_id, resumen_id, tipo, estado, intento,
              max_intentos, siguiente_intento_en, ultimo_error, creado_en
       FROM sunat_trabajos ORDER BY id DESC LIMIT 100`
    )
    .all();
  const counts = db
    .prepare(
      `SELECT estado, COUNT(*) AS count FROM sunat_trabajos GROUP BY estado`
    )
    .all();
  return NextResponse.json({
    enabled: isSunatEnabled(),
    jobs,
    counts,
  });
}

export async function POST(req: NextRequest) {
  const user = await requireApiUser();
  if (user instanceof NextResponse) return user;
  if (user.rol !== "admin") {
    return NextResponse.json({ error: "Solo administrador" }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  if (body.dailySummary) {
    const date =
      typeof body.date === "string"
        ? body.date
        : new Date().toLocaleDateString("en-CA");
    ensureDailySummary(date);
  }
  const result = await runSunatWorker();
  return NextResponse.json(result);
}
