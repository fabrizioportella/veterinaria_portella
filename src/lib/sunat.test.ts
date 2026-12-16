import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, unzipSync, zipSync } from "fflate";
import { createSunatZip, parseCdrZip } from "./sunat-soap";

test("crea ZIP SUNAT que contiene un XML firmado", () => {
  const zip = createSunatZip(
    "20123456789-01-F001-1.XML",
    '<?xml version="1.0"?><Invoice/>'
  );
  const entries = unzipSync(zip);
  assert.ok(entries["20123456789-01-F001-1.XML"]);
  assert.equal(
    new TextDecoder().decode(entries["20123456789-01-F001-1.XML"]),
    '<?xml version="1.0"?><Invoice/>'
  );
});

test("interpreta CDR aceptado, observado y rechazado sin marcarlo solo por el ZIP", () => {
  function cdr(code: string, notes?: string[]) {
    const noteXml = (notes || [])
      .map((note) => `<cbc:Note>${note}</cbc:Note>`)
      .join("");
    return `<?xml version="1.0" encoding="UTF-8"?>
<ar:ApplicationResponse xmlns:ar="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2"
 xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
 xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
${noteXml}
<cac:DocumentResponse><cac:Response>
<cbc:ReferenceID>F001-1</cbc:ReferenceID>
<cbc:ResponseCode>${code}</cbc:ResponseCode>
<cbc:Description>Respuesta SUNAT</cbc:Description>
</cac:Response><cac:DocumentReference><cbc:ID>F001-1</cbc:ID></cac:DocumentReference></cac:DocumentResponse>
</ar:ApplicationResponse>`;
  }

  function zipCdr(xml: string) {
    return Buffer.from(zipSyncWithText(xml));
  }

  function zipSyncWithText(xml: string) {
    return zipSync({ "R-20123456789-01-F001-1.xml": strToU8(xml) });
  }

  assert.equal(parseCdrZip(zipCdr(cdr("0"))).status, "aceptado");
  assert.equal(
    parseCdrZip(zipCdr(cdr("0", ["4001 - Observación"]))).status,
    "observado"
  );
  assert.equal(parseCdrZip(zipCdr(cdr("2000"))).status, "rechazado");
});
