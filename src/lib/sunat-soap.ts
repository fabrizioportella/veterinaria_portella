import { createHash } from "node:crypto";
import { strToU8, zipSync, unzipSync } from "fflate";
import { XMLParser } from "fast-xml-parser";
import { getDb } from "./db";
import {
  getSunatEndpoints,
  getSunatEnvironment,
  getSunatSolCredentials,
} from "./sunat-config";

type SoapFileResponse = {
  ticket?: string;
  statusCode?: string;
  contentBase64?: string;
  statusCdr?: {
    statusCode?: string;
    statusMessage?: string;
    contentBase64?: string;
  };
  faultCode?: string;
  faultString?: string;
};

export type CdrResult = {
  status: "aceptado" | "rechazado" | "observado";
  code: string;
  description: string;
  notes: string[];
  referenceId: string | null;
  documentId: string | null;
  xml: string;
};

function escapeXml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function sha256(value: string | Uint8Array) {
  return createHash("sha256").update(value).digest("hex");
}

function createEnvelope(body: string) {
  const creds = getSunatSolCredentials();
  const username = `${creds.ruc}${creds.user}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"
 xmlns:ser="http://service.sunat.gob.pe"
 xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">
<soapenv:Header><wsse:Security><wsse:UsernameToken>
<wsse:Username>${escapeXml(username)}</wsse:Username>
<wsse:Password>${escapeXml(creds.password)}</wsse:Password>
</wsse:UsernameToken></wsse:Security></soapenv:Header>
<soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;
}

async function postSoap(url: string, operation: string, body: string) {
  const envelope = createEnvelope(body);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "text/xml; charset=UTF-8",
      Accept: "text/xml",
      SOAPAction: `urn:${operation}`,
    },
    body: envelope,
    signal: AbortSignal.timeout(60_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`SUNAT SOAP HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  return text;
}

function parser() {
  return new XMLParser({
    ignoreAttributes: false,
    removeNSPrefix: true,
    trimValues: true,
    parseTagValue: false,
  });
}

function first(value: unknown): unknown {
  if (Array.isArray(value)) return value[0];
  return value;
}

function parseSoapEnvelope(text: string): SoapFileResponse {
  const doc = parser().parse(text) as Record<string, unknown>;
  const envelope = first(doc.Envelope) as Record<string, unknown> | undefined;
  const body = envelope?.Body as Record<string, unknown> | undefined;
  if (!body) throw new Error("SUNAT devolvió una respuesta SOAP sin Body");
  const fault = first(body.Fault) as Record<string, unknown> | undefined;
  if (fault) {
    return {
      faultCode: typeof fault.faultcode === "string" ? fault.faultcode : undefined,
      faultString: typeof fault.faultstring === "string" ? fault.faultstring : undefined,
    };
  }
  const sendBill = first(body.sendBillResponse) as Record<string, unknown> | undefined;
  if (sendBill) {
    return {
      contentBase64:
        typeof sendBill.applicationResponse === "string"
          ? sendBill.applicationResponse
          : typeof sendBill.applicationResponse === "number"
            ? String(sendBill.applicationResponse)
            : undefined,
    };
  }
  const sendSummary = first(body.sendSummaryResponse) as Record<string, unknown> | undefined;
  if (sendSummary) {
    return {
      ticket:
        typeof sendSummary.ticket === "string"
          ? sendSummary.ticket
          : undefined,
    };
  }
  const sendPack = first(body.sendPackResponse) as Record<string, unknown> | undefined;
  if (sendPack) {
    return {
      ticket:
        typeof sendPack.ticket === "string"
          ? sendPack.ticket
          : undefined,
    };
  }
  const getStatus = first(body.getStatusResponse) as Record<string, unknown> | undefined;
  if (getStatus) {
    const status = first(getStatus.status) as Record<string, unknown> | undefined;
    return {
      statusCode: typeof status?.statusCode === "string" ? status.statusCode : undefined,
      contentBase64:
        typeof status?.content === "string" ? status.content : undefined,
    };
  }
  const getStatusCdr = first(body.getStatusCdrResponse) as
    | Record<string, unknown>
    | undefined;
  if (getStatusCdr) {
    const status = first(getStatusCdr.statusCdr) as Record<string, unknown> | undefined;
    return {
      statusCdr: {
        statusCode:
          typeof status?.statusCode === "string" ? status.statusCode : undefined,
        statusMessage:
          typeof status?.statusMessage === "string" ? status.statusMessage : undefined,
        contentBase64:
          typeof status?.content === "string" ? status.content : undefined,
      },
    };
  }
  throw new Error("SUNAT devolvió una respuesta SOAP no reconocida");
}

export function createSunatZip(xmlName: string, xml: string) {
  const zip = zipSync(
    {
      "dummy/": strToU8(""),
      [xmlName]: strToU8(xml),
    },
    { level: 6 }
  );
  return Buffer.from(zip);
}

export async function sendBill(fileName: string, zip: Buffer) {
  const endpoint = getSunatEndpoints(getSunatEnvironment()).bill;
  const body = `<ser:sendBill>
<fileName>${escapeXml(fileName)}</fileName>
<contentFile>${zip.toString("base64")}</contentFile>
</ser:sendBill>`;
  const xml = await postSoap(endpoint, "sendBill", body);
  const result = parseSoapEnvelope(xml);
  if (result.faultCode || result.faultString) {
    throw new Error(`SUNAT SOAP ${result.faultCode || "FAULT"}: ${result.faultString || "Sin detalle"}`);
  }
  if (!result.contentBase64) throw new Error("SUNAT no devolvió CDR en sendBill");
  return Buffer.from(result.contentBase64, "base64");
}

export async function sendSummary(fileName: string, zip: Buffer) {
  const endpoint = getSunatEndpoints(getSunatEnvironment()).bill;
  const body = `<ser:sendSummary>
<fileName>${escapeXml(fileName)}</fileName>
<contentFile>${zip.toString("base64")}</contentFile>
</ser:sendSummary>`;
  const xml = await postSoap(endpoint, "sendSummary", body);
  const result = parseSoapEnvelope(xml);
  if (result.faultCode || result.faultString) {
    throw new Error(`SUNAT SOAP ${result.faultCode || "FAULT"}: ${result.faultString || "Sin detalle"}`);
  }
  if (!result.ticket) throw new Error("SUNAT no devolvió ticket en sendSummary");
  return result.ticket;
}

export async function getStatus(ticket: string) {
  const endpoint = getSunatEndpoints(getSunatEnvironment()).bill;
  const body = `<ser:getStatus><ticket>${escapeXml(ticket)}</ticket></ser:getStatus>`;
  const xml = await postSoap(endpoint, "getStatus", body);
  const result = parseSoapEnvelope(xml);
  if (result.faultCode || result.faultString) {
    throw new Error(`SUNAT SOAP ${result.faultCode || "FAULT"}: ${result.faultString || "Sin detalle"}`);
  }
  return {
    statusCode: result.statusCode,
    content: result.contentBase64
      ? Buffer.from(result.contentBase64, "base64")
      : null,
  };
}

export async function getStatusCdr(input: {
  ruc: string;
  tipo: "01" | "07" | "08";
  serie: string;
  numero: number;
}) {
  const endpoint = getSunatEndpoints(getSunatEnvironment()).consult;
  const body = `<ser:getStatusCdr>
<rucComprobante>${escapeXml(input.ruc)}</rucComprobante>
<tipoComprobante>${input.tipo}</tipoComprobante>
<serieComprobante>${escapeXml(input.serie)}</serieComprobante>
<numeroComprobante>${input.numero}</numeroComprobante>
</ser:getStatusCdr>`;
  const xml = await postSoap(endpoint, "getStatusCdr", body);
  const result = parseSoapEnvelope(xml);
  if (result.faultCode || result.faultString) {
    throw new Error(`SUNAT SOAP ${result.faultCode || "FAULT"}: ${result.faultString || "Sin detalle"}`);
  }
  if (!result.statusCdr) throw new Error("SUNAT no devolvió estado CDR");
  if (!result.statusCdr.contentBase64) {
    throw new Error(result.statusCdr.statusMessage || "SUNAT no devolvió el CDR");
  }
  return {
    statusCode: result.statusCdr.statusCode,
    content: Buffer.from(result.statusCdr.contentBase64, "base64"),
  };
}

export function parseCdrZip(zip: Buffer): CdrResult {
  if (zip.length > 10 * 1024 * 1024) throw new Error("CDR excede el tamaño permitido");
  const files = unzipSync(zip);
  const names = Object.keys(files).filter((name) =>
    /^R-.*\.xml$/i.test(name.split("/").pop() || "")
  );
  if (names.length !== 1) throw new Error("El CDR no contiene exactamente un XML ApplicationResponse");
  const xml = new TextDecoder("iso-8859-1").decode(files[names[0]]);
  const doc = parser().parse(xml) as Record<string, unknown>;
  const application = first(doc.ApplicationResponse) as Record<string, unknown> | undefined;
  if (!application) throw new Error("El CDR no contiene ApplicationResponse");
  const documentResponses = application.DocumentResponse;
  const response =
    first(
      first(
        Array.isArray(documentResponses)
          ? documentResponses[0]
          : documentResponses
      ) as Record<string, unknown> | undefined
    ) as Record<string, unknown> | undefined;
  const actualResponse = response?.Response as Record<string, unknown> | undefined;
  const documentReference = response?.DocumentReference as
    | Record<string, unknown>
    | undefined;
  const code = typeof actualResponse?.ResponseCode === "string"
    ? actualResponse.ResponseCode
    : "0";
  const description =
    typeof actualResponse?.Description === "string"
      ? actualResponse.Description
      : "Sin descripción";
  const referenceId =
    typeof actualResponse?.ReferenceID === "string"
      ? actualResponse.ReferenceID
      : null;
  const documentId =
    typeof documentReference?.ID === "string"
      ? documentReference.ID
      : null;
  const noteValue = application.Note;
  const notes = (Array.isArray(noteValue) ? noteValue : noteValue ? [noteValue] : [])
    .map((note) => String(note));
  const status =
    code === "0"
      ? notes.length > 0
        ? "observado"
        : "aceptado"
      : "rechazado";
  return {
    status,
    code,
    description,
    notes,
    referenceId,
    documentId,
    xml,
  };
}

export function recordSunatAudit(input: {
  comprobanteId?: number;
  resumenId?: number;
  trabajoId?: number;
  direccion: "salida" | "entrada";
  operacion: string;
  endpoint?: string;
  httpStatus?: number;
  solicitud?: string | Uint8Array;
  respuesta?: string | Uint8Array;
  estadoSunat?: string;
  codigoSunat?: string;
  mensaje?: string;
  detalle?: unknown;
}) {
  getDb().prepare(
    `INSERT INTO sunat_auditoria
     (comprobante_id, resumen_id, trabajo_id, direccion, operacion, endpoint,
      http_estado, solicitud_sha256, respuesta_sha256, estado_sunat, codigo_sunat,
      mensaje, detalle_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    input.comprobanteId ?? null,
    input.resumenId ?? null,
    input.trabajoId ?? null,
    input.direccion,
    input.operacion,
    input.endpoint ?? null,
    input.httpStatus ?? null,
    input.solicitud ? sha256(input.solicitud) : null,
    input.respuesta ? sha256(input.respuesta) : null,
    input.estadoSunat ?? null,
    input.codigoSunat ?? null,
    input.mensaje ?? null,
    input.detalle === undefined
      ? null
      : JSON.stringify(input.detalle).slice(0, 100_000)
  );
}
