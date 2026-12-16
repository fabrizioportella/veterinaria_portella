import fs from "node:fs";
import forge from "node-forge";
import { getDb } from "./db";
import type { EmisorTributario, SerieTributaria } from "./types";

export type SunatEnvironment = "pruebas" | "produccion";

export function isSunatEnabled() {
  return process.env.SUNAT_ENABLED === "1";
}

export function getSunatEnvironment(): SunatEnvironment {
  return process.env.SUNAT_ENVIRONMENT === "produccion"
    ? "produccion"
    : "pruebas";
}

export function getSunatSolCredentials() {
  const ruc = process.env.SUNAT_SOL_RUC?.trim();
  const user = process.env.SUNAT_SOL_USER?.trim();
  const password = process.env.SUNAT_SOL_PASSWORD;
  if (!ruc || !/^\d{11}$/.test(ruc)) {
    throw new Error("Configura SUNAT_SOL_RUC con 11 dígitos");
  }
  if (!user) throw new Error("Configura SUNAT_SOL_USER");
  if (!password) throw new Error("Configura SUNAT_SOL_PASSWORD");
  return { ruc, user, password };
}

export function getSunatCertificate() {
  const pemPath = process.env.SUNAT_CERT_PEM_PATH?.trim();
  const keyPath = process.env.SUNAT_KEY_PEM_PATH?.trim();
  if (pemPath && keyPath) {
    if (!fs.existsSync(pemPath) || !fs.existsSync(keyPath)) {
      throw new Error("Los archivos configurados del certificado o clave privada no existen");
    }
    return {
      certificate: fs.readFileSync(pemPath, "utf8"),
      privateKey: fs.readFileSync(keyPath, "utf8"),
    };
  }

  const p12Path = process.env.SUNAT_P12_PATH?.trim();
  const p12Password = process.env.SUNAT_P12_PASSWORD;
  if (!p12Path || p12Password === undefined) {
    throw new Error("Configura un certificado PEM/clave o un archivo P12 protegidos");
  }
  if (!fs.existsSync(p12Path)) throw new Error("El archivo P12 configurado no existe");
  const der = forge.util.createBuffer(fs.readFileSync(p12Path).toString("binary"), "raw");
  const p12 = forge.pkcs12.pkcs12FromAsn1(
    forge.asn1.fromDer(der as unknown as string),
    false,
    p12Password
  );
  const certBag = p12.getBags({ bagType: forge.pki.oids.certBag }).certBag?.[0];
  const keyBag = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })
    .pkcs8ShroudedKeyBag?.[0]
    ?? p12.getBags({ bagType: forge.pki.oids.keyBag }).keyBag?.[0];
  if (!certBag?.cert || !keyBag?.key) {
    throw new Error("El P12 no contiene certificado o clave privada");
  }
  return {
    certificate: forge.pki.certificateToPem(certBag.cert),
    privateKey: forge.pki.privateKeyToPem(keyBag.key),
  };
}

export function getActiveEmisor() {
  const environment = getSunatEnvironment();
  const emisor = getDb()
    .prepare(
      `SELECT * FROM emisores_tributarios
       WHERE activo = 1 AND ambiente = ?
       ORDER BY id DESC LIMIT 1`
    )
    .get(environment) as EmisorTributario | undefined;
  if (!emisor) throw new Error(`No hay emisor activo para ${environment}`);
  return emisor;
}

export function getActiveSerie(
  emisorId: number,
  tipo: SerieTributaria["tipo_comprobante"]
) {
  const serie = getDb()
    .prepare(
      `SELECT * FROM series_tributarias
       WHERE emisor_id = ? AND tipo_comprobante = ? AND activo = 1
       ORDER BY id DESC LIMIT 1`
    )
    .get(emisorId, tipo) as SerieTributaria | undefined;
  if (!serie) throw new Error(`No hay serie activa para ${tipo}`);
  return serie;
}

export function getSunatEndpoints(environment: SunatEnvironment) {
  if (environment === "pruebas") {
    return {
      bill: "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService",
      consult: "https://e-beta.sunat.gob.pe/ol-ti-itcpfegem-beta/billService",
    };
  }
  return {
    bill: "https://e-factura.sunat.gob.pe/ol-ti-itcpfegem/billService",
    consult: "https://e-factura.sunat.gob.pe/ol-it-wsconscpegem/billConsultService",
  };
}
