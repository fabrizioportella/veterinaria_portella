export type BillingLineInput = {
  catalogo_item_id?: number | null;
  concepto: string;
  tipo_item: "servicio" | "producto" | "manual";
  cantidad: number;
  precio_unitario: number;
  descuento_porcentaje: number;
  igv_bp: number;
};

export type CalculatedBillingLine = {
  catalogo_item_id: number | null;
  concepto: string;
  tipo_item: BillingLineInput["tipo_item"];
  cantidad_milesimas: number;
  precio_unitario_centimos: number;
  bruto_centimos: number;
  descuento_bp: number;
  descuento_centimos: number;
  igv_bp: number;
  igv_centimos: number;
  total_centimos: number;
};

export type BillingTotals = {
  subtotal_centimos: number;
  descuento_centimos: number;
  igv_centimos: number;
  total_centimos: number;
};

export function toCents(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000) {
    throw new Error("El precio debe ser un importe válido");
  }
  return Math.round(value * 100);
}

export function calculateBillingLine(
  input: BillingLineInput,
  unitPriceCents = toCents(input.precio_unitario),
  taxRateBp = input.igv_bp
): CalculatedBillingLine {
  const quantityMilli = Math.round(input.cantidad * 1000);
  const discountBp = Math.round(input.descuento_porcentaje * 100);
  if (
    !input.concepto.trim() ||
    input.concepto.trim().length > 200 ||
    !Number.isFinite(input.cantidad) ||
    input.cantidad <= 0 ||
    input.cantidad > 1_000_000 ||
    Math.abs(input.cantidad * 1000 - quantityMilli) > 0.000001 ||
    !Number.isFinite(input.descuento_porcentaje) ||
    input.descuento_porcentaje < 0 ||
    input.descuento_porcentaje > 100 ||
    !Number.isInteger(taxRateBp) ||
    taxRateBp < 0 ||
    taxRateBp > 10000
  ) {
    throw new Error("Revisa el concepto, la cantidad, el descuento y el IGV");
  }

  const grossCents = Math.round((quantityMilli * unitPriceCents) / 1000);
  const discountCents = Math.round((grossCents * discountBp) / 10000);
  const taxableCents = grossCents - discountCents;
  const taxCents = Math.round((taxableCents * taxRateBp) / 10000);
  const totalCents = taxableCents + taxCents;
  if (![grossCents, discountCents, taxCents, totalCents].every(Number.isSafeInteger)) {
    throw new Error("El importe excede el límite seguro de cálculo");
  }

  return {
    catalogo_item_id: input.catalogo_item_id ?? null,
    concepto: input.concepto.trim(),
    tipo_item: input.tipo_item,
    cantidad_milesimas: quantityMilli,
    precio_unitario_centimos: unitPriceCents,
    bruto_centimos: grossCents,
    descuento_bp: discountBp,
    descuento_centimos: discountCents,
    igv_bp: taxRateBp,
    igv_centimos: taxCents,
    total_centimos: totalCents,
  };
}

export function calculateBillingTotals(
  lines: CalculatedBillingLine[]
): BillingTotals {
  const totals = lines.reduce(
    (sum, line) => ({
      subtotal_centimos: sum.subtotal_centimos + line.bruto_centimos,
      descuento_centimos: sum.descuento_centimos + line.descuento_centimos,
      igv_centimos: sum.igv_centimos + line.igv_centimos,
      total_centimos: sum.total_centimos + line.total_centimos,
    }),
    {
      subtotal_centimos: 0,
      descuento_centimos: 0,
      igv_centimos: 0,
      total_centimos: 0,
    }
  );
  if (Object.values(totals).some((value) => !Number.isSafeInteger(value))) {
    throw new Error("El total de la venta excede el límite seguro de cálculo");
  }
  return totals;
}

export function validatePeruDocument(
  type: string,
  number: string
): string | null {
  const clean = number.replace(/\D/g, "");
  if (type === "DNI" && !/^\d{8}$/.test(clean)) {
    return "El DNI debe tener 8 dígitos";
  }
  if (type === "RUC" && !/^\d{11}$/.test(clean)) {
    return "El RUC debe tener 11 dígitos";
  }
  if (type !== "DNI" && type !== "RUC") {
    return "Tipo de documento inválido";
  }
  return null;
}
