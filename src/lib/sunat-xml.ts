import { SignedXml } from "xml-crypto";
import { getDb } from "./db";
import type { Comprobante, ComprobanteDetalle } from "./types";
import { getActiveEmisor, getActiveSerie, getSunatCertificate } from "./sunat-config";

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function money(cents: number) {
  return (cents / 100).toFixed(2);
}

export function reserveComprobanteFiscalNumber(comprobanteId: number) {
  const db = getDb();
  db.exec("BEGIN IMMEDIATE");
  try {
    const receipt = db
      .prepare(`SELECT * FROM comprobantes WHERE id = ?`)
      .get(comprobanteId) as Record<string, unknown> | undefined;
    if (!receipt) throw new Error("Comprobante no encontrado");
    if (receipt.serie && receipt.numero_correlativo) {
      db.exec("COMMIT");
      return {
        serie: String(receipt.serie),
        numero: Number(receipt.numero_correlativo),
      };
    }
    const emisor = getActiveEmisor();
    const documentType =
      receipt.tipo_comprobante === "factura" ? "factura" : "boleta";
    const serie = getActiveSerie(emisor.id, documentType);
    const number = Number(serie.siguiente_correlativo);
    if (!Number.isSafeInteger(number) || number <= 0) {
      throw new Error("Correlativo SUNAT inválido");
    }
    db.prepare(
      `UPDATE series_tributarias
       SET siguiente_correlativo = siguiente_correlativo + 1,
           actualizado_en = datetime('now','localtime')
       WHERE id = ? AND siguiente_correlativo = ?`
    ).run(serie.id, number);
    db.prepare(
      `UPDATE comprobantes
       SET emisor_id = ?, serie = ?, numero_correlativo = ?
       WHERE id = ?`
    ).run(emisor.id, serie.serie, number, comprobanteId);
    db.exec("COMMIT");
    return { serie: serie.serie, numero: number };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

export function loadComprobanteForXml(id: number) {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM comprobantes WHERE id = ?`).get(id) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error("Comprobante no encontrado");
  const detalles = db
    .prepare(`SELECT * FROM comprobante_detalles WHERE comprobante_id = ? ORDER BY id`)
    .all(id) as ComprobanteDetalle[];
  return { row, detalles };
}

export function generateSignedInvoiceXml(comprobanteId: number) {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM comprobantes WHERE id = ?`).get(comprobanteId) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error("Comprobante no encontrado");
  const details = db
    .prepare(`SELECT * FROM comprobante_detalles WHERE comprobante_id = ? ORDER BY id`)
    .all(comprobanteId) as ComprobanteDetalle[];
  const emisor = getActiveEmisor();
  if (row.emisor_id && Number(row.emisor_id) !== emisor.id) {
    throw new Error("El comprobante no pertenece al emisor activo");
  }
  const fiscalNumber = reserveComprobanteFiscalNumber(comprobanteId);
  const typeCode = row.tipo_comprobante === "factura" ? "01" : "03";
  const documentName = `${emisor.ruc}-${typeCode}-${fiscalNumber.serie}-${fiscalNumber.numero}`;
  const issueDate = String(row.fecha_emision);
  const issueTime = new Date().toISOString().slice(11, 19);
  const customerType = String(row.cliente_tipo_documento);
  const customerNumber =
    customerType === "SIN_DOCUMENTO" ? "-" : String(row.cliente_numero_documento || "-");
  const customerTypeCode =
    customerType === "RUC" ? "6" : customerType === "DNI" ? "1" : "0";

  const lineXml = details.map((line, index) => {
    const quantity = (line.cantidad_milesimas / 1000).toFixed(3);
    const unitPrice = money(line.precio_unitario_centimos);
    const lineExtension = money(line.total_centimos - line.igv_centimos);
    const taxAmount = money(line.igv_centimos);
    const gross = money(line.bruto_centimos);
    return `<cac:InvoiceLine>
<cbc:ID>${index + 1}</cbc:ID>
<cbc:InvoicedQuantity unitCode="NIU">${quantity}</cbc:InvoicedQuantity>
<cbc:LineExtensionAmount currencyID="PEN">${lineExtension}</cbc:LineExtensionAmount>
<cac:PricingReference><cac:AlternativeConditionPrice><cbc:PriceAmount currencyID="PEN">${unitPrice}</cbc:PriceAmount><cbc:PriceTypeCode>01</cbc:PriceTypeCode></cac:AlternativeConditionPrice></cac:PricingReference>
<cac:TaxTotal><cbc:TaxAmount currencyID="PEN">${taxAmount}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="PEN">${money(line.bruto_centimos - line.descuento_centimos)}</cbc:TaxableAmount><cbc:TaxAmount currencyID="PEN">${taxAmount}</cbc:TaxAmount><cac:TaxCategory><cbc:Percent>${(line.igv_bp / 100).toFixed(2)}</cbc:Percent><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:Item><cbc:Description>${escapeXml(line.concepto)}</cbc:Description></cac:Item>
<cac:Price><cbc:PriceAmount currencyID="PEN">${unitPrice}</cbc:PriceAmount></cac:Price>
</cac:InvoiceLine>`;
  }).join("");

  const taxAmount = money(Number(row.igv_centimos));
  const taxable = money(Number(row.subtotal_centimos) - Number(row.descuento_centimos));
  const total = money(Number(row.total_centimos));

  const unsigned = `<?xml version="1.0" encoding="ISO-8859-1" standalone="no" ?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
 xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
 xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"
 xmlns:ds="http://www.w3.org/2000/09/xmldsig#">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>
<cbc:UBLVersionID>2.1</cbc:UBLVersionID>
<cbc:CustomizationID>2.0</cbc:CustomizationID>
<cbc:ID>${fiscalNumber.serie}-${fiscalNumber.numero}</cbc:ID>
<cbc:IssueDate>${issueDate}</cbc:IssueDate>
<cbc:IssueTime>${issueTime}</cbc:IssueTime>
<cbc:InvoiceTypeCode>${typeCode}</cbc:InvoiceTypeCode>
<cbc:DocumentCurrencyCode>PEN</cbc:DocumentCurrencyCode>
<cac:Signature><cbc:ID>${fiscalNumber.serie}-${fiscalNumber.numero}</cbc:ID><cac:SignatoryParty><cac:PartyIdentification><cbc:ID>${emisor.ruc}</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>${escapeXml(emisor.razon_social)}</cbc:Name></cac:PartyName></cac:SignatoryParty><cac:DigitalSignatureAttachment><cac:ExternalReference><cbc:URI>#${emisor.ruc}-${fiscalNumber.serie}-${fiscalNumber.numero}</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment></cac:Signature>
<cac:AccountingSupplierParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="6">${emisor.ruc}</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>${escapeXml(emisor.nombre_comercial || emisor.razon_social)}</cbc:Name></cac:PartyName><cac:PartyLegalEntity><cbc:RegistrationName>${escapeXml(emisor.razon_social)}</cbc:RegistrationName><cac:RegistrationAddress><cbc:AddressLine><cbc:Line>${escapeXml(emisor.direccion)}</cbc:Line></cbc:AddressLine></cac:RegistrationAddress></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
<cac:AccountingCustomerParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="${customerTypeCode}">${customerNumber}</cbc:ID></cac:PartyIdentification><cac:PartyLegalEntity><cbc:RegistrationName>${escapeXml(String(row.cliente_nombre))}</cbc:RegistrationName>${row.cliente_direccion ? `<cac:RegistrationAddress><cbc:AddressLine><cbc:Line>${escapeXml(String(row.cliente_direccion))}</cbc:Line></cbc:AddressLine></cac:RegistrationAddress>` : ""}</cac:PartyLegalEntity></cac:Party></cac:AccountingCustomerParty>
<cac:TaxTotal><cbc:TaxAmount currencyID="PEN">${taxAmount}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxableAmount currencyID="PEN">${taxable}</cbc:TaxableAmount><cbc:TaxAmount currencyID="PEN">${taxAmount}</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
<cac:LegalMonetaryTotal><cbc:LineExtensionAmount currencyID="PEN">${money(Number(row.subtotal_centimos) - Number(row.descuento_centimos))}</cbc:LineExtensionAmount><cbc:TaxInclusiveAmount currencyID="PEN">${total}</cbc:TaxInclusiveAmount><cbc:AllowanceTotalAmount currencyID="PEN">${money(Number(row.descuento_centimos))}</cbc:AllowanceTotalAmount><cbc:PayableAmount currencyID="PEN">${total}</cbc:PayableAmount></cac:LegalMonetaryTotal>
${lineXml}
</Invoice>`;

  const certificate = getSunatCertificate();
  const sig = new SignedXml({
    privateKey: certificate.privateKey,
    publicCert: certificate.certificate,
  });
  sig.signatureAlgorithm = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
  sig.canonicalizationAlgorithm =
    "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
  sig.addReference({
    xpath: "//*[local-name(.)='Invoice']",
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    ],
  });
  sig.computeSignature(unsigned, {
    location: {
      reference: "//*[local-name(.)='ExtensionContent'][1]",
      action: "append",
    },
  });
  const signed = sig.getSignedXml();

  return {
    documentName,
    xmlOriginal: unsigned,
    xmlSigned: signed,
    serie: fiscalNumber.serie,
    numero: fiscalNumber.numero,
  };
}

export function generateSignedDailySummary(emisorId: number, date: string, correlativo: number) {
  const db = getDb();
  const emisor = db.prepare(`SELECT * FROM emisores_tributarios WHERE id = ?`).get(emisorId) as
    | Record<string, unknown>
    | undefined;
  if (!emisor) throw new Error("Emisor no encontrado");
  const receipts = db
    .prepare(
      `SELECT * FROM comprobantes
       WHERE emisor_id = ? AND tipo_comprobante = 'boleta'
         AND fecha_emision = ? AND serie IS NOT NULL
         AND numero_correlativo IS NOT NULL
       ORDER BY numero_correlativo LIMIT 500`
    )
    .all(emisorId, date) as Record<string, unknown>[];
  if (receipts.length === 0) throw new Error("No hay boletas pendientes para el resumen");

  const lines = receipts.map((receipt, index) => {
    const total = money(Number(receipt.total_centimos));
    const igv = money(Number(receipt.igv_centimos));
    const subtotal = money(Number(receipt.subtotal_centimos) - Number(receipt.descuento_centimos));
    const documentType = String(receipt.tipo_comprobante) === "boleta" ? "03" : "01";
    const serie = String(receipt.serie);
    const number = Number(receipt.numero_correlativo);
    const customerNumber =
      receipt.cliente_tipo_documento === "SIN_DOCUMENTO"
        ? "-"
        : String(receipt.cliente_numero_documento || "-");
    const customerType =
      receipt.cliente_tipo_documento === "RUC"
        ? "6"
        : receipt.cliente_tipo_documento === "DNI"
          ? "1"
          : "-";
    return `<sac:SummaryDocumentsLine>
<cbc:LineID>${index + 1}</cbc:LineID>
<cbc:DocumentTypeCode>${documentType}</cbc:DocumentTypeCode>
<sac:DocumentSerialID>${serie}</sac:DocumentSerialID>
<sac:StartDocumentNumberID>${number}</sac:StartDocumentNumberID>
<sac:EndDocumentNumberID>${number}</sac:EndDocumentNumberID>
<sac:TotalAmount currencyID="PEN">${total}</sac:TotalAmount>
<sac:BillingPayment><cbc:PaidAmount currencyID="PEN">${subtotal}</cbc:PaidAmount><cbc:InstructionID>01</cbc:InstructionID></sac:BillingPayment>
<cac:TaxTotal><cbc:TaxAmount currencyID="PEN">${igv}</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxAmount currencyID="PEN">${igv}</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>1000</cbc:ID><cbc:Name>IGV</cbc:Name><cbc:TaxTypeCode>VAT</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
${customerType === "-" ? "" : `<sac:CustomerDocument><cbc:ID schemeID="${customerType}">${customerNumber}</cbc:ID></sac:CustomerDocument>`}
<sac:Status><sac:StatusCode>1</sac:StatusCode></sac:Status>
</sac:SummaryDocumentsLine>`;
  }).join("");

  const documentName = `${emisor.ruc}-RC-${date.replaceAll("-", "")}-${correlativo}`;
  const unsigned = `<?xml version="1.0" encoding="ISO-8859-1" standalone="no" ?>
<SummaryDocuments xmlns="urn:sunat:names:specification:ubl:peru:schema:xsd:SummaryDocuments-1"
 xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2"
 xmlns:ds="http://www.w3.org/2000/09/xmldsig#"
 xmlns:ext="urn:oasis:names:specification:ubl:schema:xsd:CommonExtensionComponents-2"
 xmlns:sac="urn:sunat:names:specification:ubl:peru:schema:xsd:SunatAggregateComponents-1">
<ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent/></ext:UBLExtension></ext:UBLExtensions>
<cbc:UBLVersionID>2.0</cbc:UBLVersionID>
<cbc:CustomizationID>2.0</cbc:CustomizationID>
<cbc:ID>RC-${date.replaceAll("-", "")}-${correlativo}</cbc:ID>
<cbc:ReferenceDate>${date}</cbc:ReferenceDate>
<cbc:IssueDate>${date}</cbc:IssueDate>
<cbc:IssueTime>${new Date().toISOString().slice(11, 19)}</cbc:IssueTime>
<cac:Signature><cbc:ID>Sign${emisor.ruc}</cbc:ID><cac:SignatoryParty><cac:PartyIdentification><cbc:ID>${emisor.ruc}</cbc:ID></cac:PartyIdentification><cac:PartyName><cbc:Name>${escapeXml(String(emisor.razon_social))}</cbc:Name></cac:PartyName></cac:SignatoryParty><cac:DigitalSignatureAttachment><cac:ExternalReference><cbc:URI>#Sign${emisor.ruc}</cbc:URI></cac:ExternalReference></cac:DigitalSignatureAttachment></cac:Signature>
<sac:AccountingSupplierParty><cbc:CustomerAssignedAccountID>${emisor.ruc}</cbc:CustomerAssignedAccountID><cbc:AdditionalAccountID>6</cbc:AdditionalAccountID></sac:AccountingSupplierParty>
${lines}
</SummaryDocuments>`;

  const certificate = getSunatCertificate();
  const sig = new SignedXml({
    privateKey: certificate.privateKey,
    publicCert: certificate.certificate,
  });
  sig.signatureAlgorithm = "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256";
  sig.canonicalizationAlgorithm = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
  sig.addReference({
    xpath: "//*[local-name(.)='SummaryDocuments']",
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
    transforms: [
      "http://www.w3.org/2000/09/xmldsig#enveloped-signature",
      "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    ],
  });
  sig.computeSignature(unsigned, {
    location: {
      reference: "//*[local-name(.)='ExtensionContent'][1]",
      action: "append",
    },
  });
  return {
    documentName,
    xmlOriginal: unsigned,
    xmlSigned: sig.getSignedXml(),
  };
}
