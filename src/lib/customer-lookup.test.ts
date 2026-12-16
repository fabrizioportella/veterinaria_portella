import assert from "node:assert/strict";
import { after, test } from "node:test";
import { lookupCustomerDocument } from "./customer-lookup";

const originalEndpoint = process.env.CUSTOMER_LOOKUP_URL;
const originalApiKey = process.env.CUSTOMER_LOOKUP_API_KEY;
const originalFetch = globalThis.fetch;

after(() => {
  if (originalEndpoint === undefined) delete process.env.CUSTOMER_LOOKUP_URL;
  else process.env.CUSTOMER_LOOKUP_URL = originalEndpoint;
  if (originalApiKey === undefined) delete process.env.CUSTOMER_LOOKUP_API_KEY;
  else process.env.CUSTOMER_LOOKUP_API_KEY = originalApiKey;
  globalThis.fetch = originalFetch;
});

test("maps authorized-provider fiscal fields and sends document query server-side", async () => {
  process.env.CUSTOMER_LOOKUP_URL = "https://provider.example/lookup";
  process.env.CUSTOMER_LOOKUP_API_KEY = "test-only-token";
  let requestedUrl = "";
  let authorization = "";
  globalThis.fetch = async (input, init) => {
    requestedUrl = String(input);
    authorization = new Headers(init?.headers).get("Authorization") || "";
    return new Response(
      JSON.stringify({
        tipo_documento: "RUC",
        numero_documento: "20123456789",
        nombre: "Empresa de prueba S.A.C.",
        nombre_comercial: "Empresa",
        direccion: "Av. Lima 123",
        estado_contribuyente: "ACTIVO",
        condicion_domicilio: "HABIDO",
        departamento: "Lima",
        provincia: "Lima",
        distrito: "Miraflores",
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const result = await lookupCustomerDocument("RUC", "20123456789");
  const url = new URL(requestedUrl);
  assert.equal(url.searchParams.get("documentType"), "RUC");
  assert.equal(url.searchParams.get("documentNumber"), "20123456789");
  assert.equal(authorization, "Bearer test-only-token");
  assert.deepEqual(result, {
    tipo_documento: "RUC",
    numero_documento: "20123456789",
    nombre: "Empresa de prueba S.A.C.",
    nombres: undefined,
    apellido_paterno: undefined,
    apellido_materno: undefined,
    nombre_comercial: "Empresa",
    direccion: "Av. Lima 123",
    estado_contribuyente: "ACTIVO",
    condicion_domicilio: "HABIDO",
    departamento: "Lima",
    provincia: "Lima",
    distrito: "Miraflores",
  });
});

test("rejects results that do not match the requested document", async () => {
  process.env.CUSTOMER_LOOKUP_URL = "https://provider.example/lookup";
  delete process.env.CUSTOMER_LOOKUP_API_KEY;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        tipo_documento: "RUC",
        numero_documento: "20999999999",
        nombre: "Otra empresa",
      }),
      { status: 200 }
    );

  await assert.rejects(
    lookupCustomerDocument("RUC", "20123456789"),
    /no coincide con el documento/
  );
});
